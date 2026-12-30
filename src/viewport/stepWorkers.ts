import {
  Aetheris,
  type StepInspection,
  type StepInspectionPacket,
  type DisplayMeshDefinition
} from '@aetheris/cad';
import type { PreviewPart } from './stepStream';

type Lane = {
  cad: Aetheris;
  home?: PreviewPart[]; // no home = interactive reserve
  busy?: PreviewPart;
  assisting?: boolean;
  workMs: number;
  jobs: number;
};

// One source worker, bounded independent WASM heaps and room for the renderer.
// Conservative on devices without a memory hint. Tiny jobs stay on the source.
export function inspectionWorkers(
  count: number,
  cores = navigator.hardwareConcurrency || 2,
  memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
) {
  if (count < 8 || cores < 4 || (memory && memory < 4)) return 1;
  const cap = memory === undefined || memory <= 4 ? 3 : 8;
  return Math.min(cap, Math.floor(cores / 2), Math.ceil(count / 12) + 1);
}

// Preserve the first views in screen-area order. Stripe the rest by approximate
// cost, largest first. Only the coordinator can claim a definition. Workers
// steal from the longest remaining queue and never duplicate an active import.
function distribute(ordered: PreviewPart[], count: number) {
  if (count === 1) return [[...ordered].reverse()];
  const split = Math.ceil(ordered.length / 4);
  const homes = Array.from({ length: count }, () => [] as PreviewPart[]);
  homes[0] = ordered.slice(0, split);
  ordered
    .slice(split)
    .sort((a, b) => b.faces - a.faces)
    .forEach((p, i) => homes[1 + (i % (count - 1))].push(p));
  return homes.map((home) => home.reverse());
}

export class StepWorkers {
  private lanes = new Set<Lane>();
  private stopped = false;
  private paused = false;
  private starting = 0;
  private requested?: PreviewPart;
  private readonly pending: Set<PreviewPart>;
  private readonly homes: PreviewPart[][];
  private readonly count: number;
  private readonly started = performance.now();
  private steals = 0;
  private packetMs = 0;
  private preparing = false;
  private fallbacks = 0;
  private prioritized = 0;
  private faceJobs = 0;
  private faceBytes = 0;
  private faceFallbacks = 0;
  private hidden = new Set<string>();

  get deferred() {
    return this.hidden.size;
  }

  defer(ids: Set<string>) {
    if (this.stopped) return;
    const next = new Set([...this.pending].filter((p) => ids.has(p.id)).map((p) => p.id));
    if (this.hidden.size === next.size && [...next].every((id) => this.hidden.has(id))) return;
    this.hidden = next;
    this.pump();
    if (this.paused || this.preparing) this.changed();
  }

  constructor(
    private source: Aetheris,
    private index: StepInspection,
    queue: PreviewPart[],
    private changed: () => void,
    private complete: (part: PreviewPart, mesh?: DisplayMeshDefinition, error?: unknown) => void,
    private fail: (message: string) => void,
    count = inspectionWorkers(queue.length)
  ) {
    this.pending = new Set(queue);
    this.count = count;
    this.homes = distribute(queue, Math.max(1, count - 1));
  }

  start(warm?: Promise<Aetheris | undefined>) {
    if (this.count === 1) {
      void warm?.then((cad) => cad?.terminate());
      this.join(this.source);
    } else {
      this.starting = this.count;
      for (let i = 0; i < this.count; i++) void this.spawn(i === 0 ? warm : undefined);
    }
  }

  private async spawn(warm?: Promise<Aetheris | undefined>) {
    let cad: Aetheris;
    try {
      const ready = warm ? await warm : undefined;
      if (this.stopped) {
        ready?.terminate();
        return;
      }
      cad = ready ?? (await Aetheris.create({ worker: true }));
    } catch (e) {
      if (this.stopped) return;
      this.starting--;
      console.warn('STEP preview continuing with fewer workers', e);
      if (!this.lanes.size && !this.starting) this.join(this.source);
      return;
    }
    if (this.stopped) {
      cad.terminate();
      return;
    }
    this.starting--;
    this.join(cad);
  }

  private join(cad: Aetheris) {
    // The first ready worker takes visible geometry, the next stays available
    // for a click even when every background job takes seconds.
    const i = this.lanes.size;
    this.lanes.add({ cad, home: i === 1 ? undefined : this.homes[Math.max(0, i - 1)], workMs: 0, jobs: 0 });
    this.pump();
  }

  select(part?: PreviewPart) {
    this.requested = part && this.pending.has(part) ? part : undefined;
    this.pump();
  }
  pause(value: boolean) {
    this.paused = value;
    this.pump();
  }
  get done() {
    return !this.pending.size && ![...this.lanes].some((l) => l.busy);
  }
  stats() {
    return {
      elapsedMs: Math.round(performance.now() - this.started),
      packetMs: Math.round(this.packetMs),
      steals: this.steals,
      prioritized: this.prioritized,
      fallbacks: this.fallbacks,
      faceJobs: this.faceJobs,
      faceBytes: this.faceBytes,
      faceFallbacks: this.faceFallbacks,
      lanes: [...this.lanes].map((l) => ({
        jobs: l.jobs,
        workMs: Math.round(l.workMs),
        interactive: !l.home
      }))
    };
  }
  private claim(home?: PreviewPart[]) {
    if (this.requested) {
      const part = this.requested;
      this.requested = undefined;
      this.prioritized++;
      return part;
    }
    if (!home) return;
    // Sleeping entries retain their position and can wake up on the next view.
    const take = (queue: PreviewPart[]) => {
      for (let i = queue.length - 1; i >= 0; i--) {
        const part = queue[i];
        if (this.hidden.has(part.id)) continue;
        queue.splice(i, 1);
        if (this.pending.has(part)) return part;
      }
    };
    const own = take(home);
    if (own) return own;
    for (const other of [...this.homes].sort((a, b) => b.length - a.length)) {
      if (other === home) continue;
      const part = take(other);
      if (part) {
        this.steals++;
        return part;
      }
    }
  }

  private pump() {
    // At most one packet is being produced. This bounds both memory and the
    // amount of work in front of an interactive request at the source.
    if (this.stopped || this.paused || this.preparing) return;
    for (const lane of this.lanes) {
      if (lane.busy || lane.assisting || !this.pending.size) continue;
      const part = this.claim(lane.home);
      if (!part) continue;
      this.pending.delete(part);
      this.hidden.delete(part.id);
      lane.busy = part;
      part.state = 'loading';
      void this.execute(lane, part).catch((e) => {
        if (!this.stopped) this.fail(String(e));
      });
      break;
    }
    this.changed();
    if (this.done) this.dispose();
  }

  // A worker can lend its WASM heap only after every visible definition
  // has an owner. Keep the interactive lane and the source free for clicks.
  private borrowFaces() {
    if (this.stopped || this.paused || this.requested || this.pending.size !== this.hidden.size) return;
    const helpers = [...this.lanes]
      .filter((l) => l.home && !l.busy && !l.assisting && l.cad !== this.source)
      .slice(0, 2);
    if (!helpers.length) return;
    const start = performance.now();
    for (const helper of helpers) helper.assisting = true;
    return {
      peers: helpers.map((l) => l.cad),
      release: ({ bytes, error }: { bytes: number; error?: string }) => {
        for (const helper of helpers) {
          helper.assisting = false;
          helper.workMs += performance.now() - start;
        }
        this.faceBytes += bytes;
        if (error) {
          this.faceFallbacks++;
          console.warn('STEP face work returned to the importing worker', error);
        } else this.faceJobs++;
        this.pump();
      }
    };
  }

  private async fetch(lane: Lane, part: PreviewPart) {
    const direct = () => this.source.inspectStepPart(this.index.sessionId, part.id);
    if (lane.cad === this.source) {
      const start = performance.now();
      try {
        return await direct();
      } finally {
        lane.workMs += performance.now() - start;
      }
    }
    let packet: StepInspectionPacket;
    const start = performance.now();
    this.preparing = true;
    try {
      packet = await this.source.stepInspectionPacket(this.index.sessionId, part.id);
      if (packet.id !== part.id || packet.root !== part.root) throw Error('Mismatched STEP packet');
    } catch (e) {
      if (this.stopped) throw e;
      if (isWorkerError(e)) {
        this.fail(String(e));
        throw e;
      }
      this.fallbacks++;
      return await direct();
    } finally {
      this.packetMs += performance.now() - start;
      this.preparing = false;
    }
    if (this.stopped) return;
    const sent = performance.now();
    try {
      const result = lane.cad.inspectStepPacket(
        packet,
        part.faces >= 64 && this.count >= 3 ? () => this.borrowFaces() : undefined
      );
      this.pump();
      return await result;
    } catch (e) {
      // A packet is a transport optimization. Confirm a refusal on the original
      // document so a serialization issue cannot silently hide a usable part.
      if (this.stopped || isWorkerError(e)) throw e;
      this.fallbacks++;
      return await direct();
    } finally {
      lane.workMs += performance.now() - sent;
    }
  }

  private async execute(lane: Lane, part: PreviewPart) {
    let mesh: DisplayMeshDefinition | undefined;
    let error: unknown;
    try {
      mesh = await this.fetch(lane, part);
      if (mesh?.id !== part.id) throw Error('STEP worker returned the wrong definition');
    } catch (e) {
      mesh = undefined;
      error = e;
    }
    if (this.stopped) return;
    lane.busy = undefined;
    lane.jobs++;
    if (isWorkerError(error)) {
      if (lane.cad === this.source) throw error;
      this.lanes.delete(lane);
      lane.cad.terminate();
      const next = this.lanes.values().next().value;
      part.state = 'waiting';
      this.pending.add(part);
      this.homes[0].push(part);
      this.requested ??= part;
      if (!next) {
        this.join(this.source);
        return;
      }
      if ([...this.lanes].every((l) => !l.home)) next.home = this.homes[0];
    } else this.complete(part, mesh, error);
    if (this.done) this.dispose();
    else if (!this.paused) this.pump();
    else this.changed();
  }

  dispose() {
    if (this.stopped) return;
    this.stopped = true;
    for (const lane of this.lanes) if (lane.cad !== this.source) lane.cad.terminate();
    this.source.terminate();
    this.lanes.clear();
  }
}

function isWorkerError(error: unknown) {
  return (error as { code?: string } | undefined)?.code?.startsWith('worker-');
}
