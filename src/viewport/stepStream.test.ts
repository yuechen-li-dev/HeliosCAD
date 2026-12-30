import { Matrix4 } from 'three';
import type { TelosLine } from '@aetheris/three-telos';
import { inspectionBounds, visibilityBatch } from './stepVisibility';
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

function pool(
  count: number,
  ids: string[],
  firstFaces = ids.length,
  { duplicate = false, gap = false, entities = '' } = {}
) {
  const queue = ids.map<PreviewPart>((id, i) => ({
    id,
    name: id,
    root: i + 1,
    equivalentTo: duplicate && i === 1 ? ids[0] : undefined,
    faces: i === 0 ? firstFaces : ids.length - i,
    lines: [],
    copies: 1,
    state: 'waiting'
  }));
  const source = {
    terminate: vi.fn(),
    stepInspectionPacket: vi.fn(async (_: string, id: string) => ({ id, root: ids.indexOf(id) + 1, entities }))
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
            else resolve({ id, identity: id, indices: new Uint32Array([0, 1, 2]), ranges: [{ triangleCount: gap ? 0 : 1 }] });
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

it('tests all occurrences, keeps uncertain bounds eager and wakes offscreen copies when panning', () => {
  const line = (id: string, x: number, z = 0.5) =>
    ({
      identity: { definitionId: id, occurrenceId: id },
      id,
      points: [-0.1, -0.1, 0, 0.1, 0.1, 0],
      transform: new Matrix4().makeTranslation(x, 0, z).toArray()
    }) as TelosLine;
  const bounds = inspectionBounds([
    line('pin', 0),
    line('pin', 0.5),
    line('off', 3),
    line('near', 0, 0),
    line('back', 0)
  ]);
  const waiting = new Set(['pin', 'off', 'near', 'back', 'unknown']);
  const batch = visibilityBatch(bounds, waiting, new Matrix4(), 800, 600);
  expect(batch.rectangles.length).toBe(15);
  expect(batch.deferred([false, true, false])).toEqual(new Set(['off', 'back']));
  expect(batch.deferred()).toEqual(new Set(['off']));
  const moved = visibilityBatch(bounds, waiting, new Matrix4().makeTranslation(-3, 0, 0), 800, 600);
  expect(moved.deferred([true]).has('off')).toBe(false);
});

it('skips hidden packets, allows an explicit pick and drains on load all', async () => {
  const { workers, waiting, source, queue, finish } = pool(3, ['case', 'pin', 'shaft', 'guard']);
  workers.defer(new Set(['pin', 'shaft', 'guard']));
  await vi.waitFor(() => expect(waiting.has('case')).toBe(true));
  waiting.get('case')!();
  await vi.waitFor(() => expect(finish).toHaveBeenCalledOnce());
  expect(workers.done).toBe(false);
  expect(source.stepInspectionPacket).toHaveBeenCalledTimes(1);
  workers.select(queue[2]);
  await vi.waitFor(() => expect(waiting.has('shaft')).toBe(true));
  expect(workers.deferred).toBe(2);
  waiting.get('shaft')!();
  workers.defer(new Set());
  await vi.waitFor(() => expect(waiting.size).toBe(2));
  waiting.get('guard')!();
  waiting.get('pin')!();
  await vi.waitFor(() => expect(workers.done).toBe(true));
  expect(source.stepInspectionPacket).toHaveBeenCalledTimes(4);
  expect(source.terminate).toHaveBeenCalledOnce();
});

it('only lends unused background workers and keeps a lane for a pick during a face job', async () => {
  const { workers, queue, lanes, waiting } = pool(4, ['cover', 'peg', 'nut', 'pin'], 1086);
  workers.defer(new Set(['peg', 'nut', 'pin']));
  await vi.waitFor(() => expect(waiting.has('cover')).toBe(true));
  const [, borrow] = lanes[0].inspectStepPacket.mock.calls[0] as unknown as Parameters<
    Aetheris['inspectStepPacket']
  >;
  const lease = borrow!()!;
  expect(lease.peers).toEqual([lanes[2], lanes[3]]);
  expect(borrow!()).toBeUndefined();
  workers.select(queue[1]);
  await vi.waitFor(() => expect(lanes[1].inspectStepPacket).toHaveBeenCalledOnce());
  workers.defer(new Set());
  expect(lanes[2].inspectStepPacket).not.toHaveBeenCalled();
  lease.release({ bytes: 12345 });
  await vi.waitFor(() => expect(waiting.size).toBe(4));
  expect(workers.stats()).toMatchObject({ faceJobs: 1, faceBytes: 12345, faceFallbacks: 0 });
  for (const finish of [...waiting.values()]) finish();
  await vi.waitFor(() => expect(workers.done).toBe(true));
});

it('shares a verified duplicate preview even if the second definition loads first', async () => {
  const { workers, waiting, queue, source, finish } = pool(3, ['bolt', 'copy'], 2, { duplicate: true });
  workers.defer(new Set(['bolt']));
  await vi.waitFor(() => expect(waiting.has('copy')).toBe(true));
  workers.select(queue[0]);
  expect(waiting.has('bolt')).toBe(false);
  waiting.get('copy')!();
  await vi.waitFor(() => expect(workers.done).toBe(true));
  expect(source.stepInspectionPacket).toHaveBeenCalledTimes(1);
  expect(workers.stats().reused).toBe(1);
  expect(finish.mock.calls.map(([part, mesh]) => [part.id, mesh.id, mesh.identity])).toEqual([
    ['copy', 'copy', 'copy'],
    ['bolt', 'bolt', 'bolt']
  ]);
});

it('retries an equivalent definition independently after losing a worker', async () => {
  const { workers, waiting, source } = pool(4, ['bolt', 'copy'], 2, { duplicate: true });
  await vi.waitFor(() => expect(waiting.has('bolt')).toBe(true));
  waiting.get('bolt')!({ code: 'worker-error' });
  await vi.waitFor(() => expect(waiting.has('bolt')).toBe(true));
  waiting.get('bolt')!();
  await vi.waitFor(() => expect(workers.done).toBe(true));
  expect(source.stepInspectionPacket).toHaveBeenCalledTimes(2);
  expect(workers.stats().reused).toBe(1);
});

it('keeps a partial mesh local to its definition and retries the other solid', async () => {
  const { workers, waiting, source } = pool(3, ['bolt', 'copy'], 2, { duplicate: true, gap: true });
  await vi.waitFor(() => expect(waiting.has('bolt')).toBe(true));
  waiting.get('bolt')!();
  await vi.waitFor(() => expect(waiting.has('copy')).toBe(true));
  waiting.get('copy')!();
  await vi.waitFor(() => expect(workers.done).toBe(true));
  expect(source.stepInspectionPacket).toHaveBeenCalledTimes(2);
  expect(workers.stats().reused).toBe(0);
});

it('reserves two peers for dense supports and releases them to the visible queue', async () => {
  const entities = ('RATIONAL_B_SPLINE_SURFACE(((' + '1,'.repeat(1024) + '1)));').repeat(2);
  const { workers, queue, lanes, waiting } = pool(4, ['thread', 'pin', 'nut', 'plate'], 110, { entities });
  await vi.waitFor(() => expect(waiting.has('thread')).toBe(true));
  const [, borrow] = lanes[0].inspectStepPacket.mock.calls[0] as unknown as Parameters<
    Aetheris['inspectStepPacket']
  >;
  const lease = borrow!()!;
  expect(lease.peers).toEqual([lanes[2], lanes[3]]);
  workers.select(queue[1]);
  await vi.waitFor(() => expect(lanes[1].inspectStepPacket).toHaveBeenCalledOnce());
  lease.release({ bytes: 100 });
  await vi.waitFor(() => expect(waiting.size).toBe(4));
  for (const finish of [...waiting.values()]) finish();
  await vi.waitFor(() => expect(workers.done).toBe(true));
});
