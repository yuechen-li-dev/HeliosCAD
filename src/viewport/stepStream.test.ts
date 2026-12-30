import { expect, it, vi } from 'vitest';
import { StepStream, type PreviewPart } from './stepStream';
import { inspectionWorkers, StepWorkers } from './stepWorkers';
import type { Aetheris } from '@aetheris/cad';

const fake = vi.hoisted(() => ({
  create: vi.fn(),
  setScene: vi.fn(),
  fit: vi.fn()
}));
vi.mock('@aetheris/cad', () => ({ Aetheris: { create: fake.create } }));
vi.mock('@aetheris/three-telos', () => ({
  TelosHost: {
    create: async () => ({
      camera: { orient: vi.fn() },
      attach: vi.fn(),
      setScene: fake.setScene,
      fit: fake.fit,
      setHighlights: vi.fn(),
      dispose: vi.fn()
    })
  },
  fromDisplayMesh: ({ definitions }: { definitions: { id: string }[] }) => ({
    meshes: definitions.map((d) => ({ identity: { definitionId: d.id } }))
  })
}));

it('shows the enclosure first, pauses between parts and loads a requested fastener once for both copies', async () => {
  const parts = [
    { id: 'rail', lines: [0, 0, 0, 120, 1, 1] },
    { id: 'screw', lines: [0, 0, 0, 5, 5, 10] },
    { id: 'door', lines: [0, 0, 0, 80, 80, 1] }
  ].map((p, i) => ({ ...p, root: i + 1, name: p.id, faces: 6 }));
  const occurrences = ['rail', 'screw', 'screw', 'door'].map((definitionId, i) => ({
    id: String(i),
    definitionId
  }));
  const requests: string[] = [];
  const pending: Array<() => void> = [];
  const terminate = vi.fn();
  fake.create.mockResolvedValueOnce({
    inspectStep: async () => ({ sessionId: 'test', parts, occurrences, warnings: [] }),
    inspectStepPart: async (_: string, id: string) => {
      requests.push(id);
      await new Promise<void>((resolve) => pending.push(resolve));
      return { id, indices: [0, 1, 2], ranges: [] };
    },
    terminate
  });
  const canvas = document.createElement('canvas');
  const fail = vi.fn();
  const stream = new StepStream(canvas, vi.fn(), fail);
  try {
    await stream.start(new File([], 'assembly.step'));
    expect(canvas.dataset.outlines).toBe('4');
    expect(requests).toEqual(['door']);
    stream.pause();
    stream.select('screw');
    pending.shift()!();
    await vi.waitFor(() => expect(canvas.dataset.outlines).toBe('3'));
    expect(requests).toEqual(['door']);
    stream.pause();
    expect(requests).toEqual(['door', 'screw']);
    pending.shift()!();
    await vi.waitFor(() => expect(requests).toEqual(['door', 'screw', 'rail']));
    expect(canvas.dataset.outlines).toBe('1');
    expect(fake.fit).toHaveBeenCalledTimes(1);
    const paints = fake.setScene.mock.calls.length;
    stream.dispose();
    pending.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.setScene).toHaveBeenCalledTimes(paints);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(fail).not.toHaveBeenCalled();
  } finally {
    stream.dispose();
  }
});

it('bounds independent WASM heaps by work, cores and available memory hints', () => {
  expect(inspectionWorkers(3, 16, 8)).toBe(1);
  expect(inspectionWorkers(90, 2, 8)).toBe(1);
  expect(inspectionWorkers(90, 4, 4)).toBe(2);
  expect(inspectionWorkers(90, 16)).toBe(3);
  expect(inspectionWorkers(193, 64, 8)).toBe(8);
});

function pool(count: number, ids: string[]) {
  const queue = ids.map<PreviewPart>((id, i) => ({
    id,
    name: id,
    root: i + 1,
    faces: ids.length - i,
    lines: [],
    copies: 1,
    state: 'waiting'
  }));
  const source = {
    terminate: vi.fn(),
    stepInspectionPacket: vi.fn(async (_: string, id: string) => ({ id, root: ids.indexOf(id) + 1 }))
  };
  const waiting = new Map<string, (error?: unknown) => void>();
  const lanes = Array.from({ length: count }, () => ({
    terminate: vi.fn(),
    inspectStepPacket: vi.fn(
      ({ id }: { id: string }) =>
        new Promise((resolve, reject) => {
          waiting.set(id, (error) => {
            waiting.delete(id);
            if (error) reject(error);
            else resolve({ id });
          });
        })
    )
  }));
  for (const lane of lanes) fake.create.mockResolvedValueOnce(lane);
  const finish = vi.fn(),
    fail = vi.fn();
  const workers = new StepWorkers(
    source as unknown as Aetheris,
    { sessionId: 'example', occurrences: [], warnings: [], parts: queue },
    queue,
    vi.fn(),
    finish,
    fail,
    count
  );
  workers.start();
  return { workers, queue, waiting, finish, fail, source, lanes };
}

it('lets a click pass a heavy import, steals from another queue, and drains in-flight work before releasing the source', async () => {
  const { workers, queue, waiting, finish, fail, source, lanes } = pool(3, ['cover', 'bolt', 'pin', 'rail']);
  await vi.waitFor(() => expect([...waiting.keys()]).toEqual(['cover', 'bolt']));
  workers.select(queue[3]);
  workers.select(queue[3]);
  await vi.waitFor(() => expect(waiting.has('rail')).toBe(true));
  waiting.get('rail')!();
  waiting.get('cover')!();
  await vi.waitFor(() => expect(waiting.has('pin')).toBe(true));
  expect(workers.stats()).toMatchObject({ steals: 1, prioritized: 1 });
  expect(finish.mock.calls[0][0].id).toBe('rail');
  waiting.get('pin')!();
  await vi.waitFor(() => expect(finish).toHaveBeenCalledTimes(3));
  expect(workers.done).toBe(false);
  expect(source.terminate).not.toHaveBeenCalled();
  waiting.get('bolt')!();
  await vi.waitFor(() => expect(workers.done).toBe(true));
  expect(finish).toHaveBeenCalledTimes(4);
  expect(fail).not.toHaveBeenCalled();
  expect(source.terminate).toHaveBeenCalledTimes(1);
  for (const lane of lanes) expect(lane.terminate).toHaveBeenCalledTimes(1);
});

it('retires a lost worker and retries its definition without accepting a duplicate', async () => {
  const { workers, waiting, finish, fail, lanes } = pool(2, ['cover', 'pin']);
  await vi.waitFor(() => expect(waiting.has('cover')).toBe(true));
  waiting.get('cover')!({ code: 'worker-error' });
  await vi.waitFor(() => expect(lanes[1].inspectStepPacket).toHaveBeenCalled());
  waiting.get('cover')!();
  await vi.waitFor(() => expect(waiting.has('pin')).toBe(true));
  workers.dispose();
  waiting.get('pin')!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(finish).toHaveBeenCalledTimes(1);
  expect(fail).not.toHaveBeenCalled();
});

it('releases a speculative worker even if indexing was cancelled first', async () => {
  const cad = { inspectStep: vi.fn(), terminate: vi.fn() };
  const warm = { terminate: vi.fn() };
  let finishIndex!: (value: null) => void, finishWarm!: (worker: typeof warm) => void;
  cad.inspectStep.mockReturnValue(
    new Promise<null>((resolve) => {
      finishIndex = resolve;
    })
  );
  fake.create.mockResolvedValueOnce(cad).mockReturnValueOnce(
    new Promise<typeof warm>((resolve) => {
      finishWarm = resolve;
    })
  );
  vi.stubGlobal('navigator', { hardwareConcurrency: 8, deviceMemory: 8 });
  try {
    const stream = new StepStream(document.createElement('canvas'), vi.fn(), vi.fn());
    const opening = stream.start({ size: 32 * 1024 * 1024 } as File);
    await vi.waitFor(() => expect(cad.inspectStep).toHaveBeenCalled());
    stream.dispose();
    finishWarm(warm);
    finishIndex(null);
    await opening;
    expect(warm.terminate).toHaveBeenCalledTimes(1);
    expect(cad.terminate).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
