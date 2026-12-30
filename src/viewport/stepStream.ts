import { inspectionBounds, visibilityBatch } from './stepVisibility';
import { StepWorkers, inspectionWorkers } from './stepWorkers';
import {
  Aetheris,
  type DisplayMeshDefinition,
  type StepInspection,
  type StepInspectionPart
} from '@aetheris/cad';
import {
  TelosHost,
  fromDisplayMesh,
  type TelosHit,
  type TelosLine,
  type TelosMesh
} from '@aetheris/three-telos';

export interface PreviewPart extends StepInspectionPart {
  copies: number;
  state: 'waiting' | 'loading' | 'ready' | 'partial' | 'failed';
  issue?: string;
  mesh?: DisplayMeshDefinition;
}
export type PreviewState = {
  bom?: StepInspection['bom'];
  parts: PreviewPart[];
  warnings: readonly string[];
  selected?: string;
  isolated: boolean;
  copies: number;
  done: boolean;
  paused: boolean;
  deferred: number;
};

function priority(part: PreviewPart) {
  // Large and cheap shells first. Never use chord extents as engineering bounds.
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < part.lines.length; i++) {
    min[i % 3] = Math.min(min[i % 3], part.lines[i]);
    max[i % 3] = Math.max(max[i % 3], part.lines[i]);
  }
  if (!part.lines.length) return 0;
  // Approximate projected area in an isometric view. Limit the reuse bonus:
  // a bag of fasteners should not hold up the enclosure.
  const [x, y, z] = max.map((v, i) => v - min[i]);
  return ((x * y + x * z + y * z) * Math.sqrt(Math.min(part.copies, 16))) / Math.max(1, part.faces);
}

function packEdges(mesh: DisplayMeshDefinition) {
  const data: number[] = [];
  for (const { points, closed } of mesh.edges ?? []) {
    for (let i = 1; i < points.length; i++) data.push(...points[i - 1], ...points[i]);
    if (closed && points.length > 2) data.push(...points[points.length - 1], ...points[0]);
  }
  return Float32Array.from(data);
}

export class StepStream {
  private cad?: Aetheris;
  private host?: TelosHost;
  private index?: StepInspection;
  private state: PreviewState = {
    parts: [],
    warnings: [],
    copies: 0,
    isolated: false,
    done: false,
    deferred: 0,
    paused: false
  };
  private outlines: TelosLine[] = [];
  private readonly outlinesByPart = new Map<string, TelosLine[]>();
  private visibleMeshes: readonly TelosMesh[] = [];
  private visibleOutlines: readonly TelosLine[] = [];
  private workers?: StepWorkers;
  private warm?: Promise<Aetheris | undefined>;
  private stopped = false;
  private paintTimer?: number;
  private lastPaint = 0;
  private framed = false;
  private abort = new AbortController();
  private occurrence?: string;
  private eager = false;
  private viewGeneration = 0;
  private checking = false;
  private cameraKey = '';
  private needsVisibility = true;
  private depthChecks = 0;
  private maxDeferred = 0;
  private stopVisibility?: () => void;
  private lookup = new Map<string, PreviewPart>();

  constructor(
    private canvas: HTMLCanvasElement,
    private update: (state: PreviewState) => void,
    private fail: (message: string) => void
  ) {}

  async start(file: File) {
    // Let a cancelled mount finish before allocating a worker and another WASM heap.
    await Promise.resolve();
    if (this.stopped) return false;
    const cad = await Aetheris.create({ worker: true });
    if (this.stopped) {
      cad.terminate();
      return;
    }
    this.cad = cad;
    // Overlap a single worker boot with indexing, before we know the part count.
    // Gate speculation on the file size and the same device limits as the pool.
    if (file.size >= 16 * 1024 * 1024 && inspectionWorkers(8) > 1)
      this.warm = Aetheris.create({ worker: true }).catch(() => undefined);
    const index = await cad.inspectStep(file);
    if (this.stopped || !index) return false;
    this.index = index;
    const parents = new Map(index.occurrences.map((o) => [o.id, o.path]));
    const product = new Map<string, string>();
    for (const o of index.occurrences) {
      const parent = parents.get(o.parentId ?? '');
      if (parent && o.definitionId && !product.has(o.definitionId)) product.set(o.definitionId, parent);
    }
    const counts = new Map<string, number>();
    for (const p of index.parts) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
    const parts = index.parts.map<PreviewPart>((p) => ({
      ...p,
      name:
        counts.get(p.name)! > 1
          ? product.get(p.id)
            ? product.get(p.id) + ' · ' + p.name
            : p.name + ' · ' + (p.root ? '#' + p.root : p.id)
          : p.name,
      copies: 0,
      state: p.root === null ? 'failed' : 'waiting',
      issue:
        p.root === null
          ? 'No solid in this product. Check the source for surfaces or missing components.'
          : undefined
    }));
    for (const part of parts) this.lookup.set(part.id, part);
    for (const o of index.occurrences) {
      const part = this.lookup.get(o.definitionId!);
      if (!part) continue;
      part.copies++;
      if (part.lines.length)
        this.outlines.push({
          id: o.id,
          identity: { occurrenceId: o.id, definitionId: part.id },
          transform: o.transform,
          segments: true,
          points: part.lines,
          color: [0.27, 0.53, 0.63, 1],
          widthPixels: 1,
          includeInFit: true
        });
    }
    this.state = {
      ...this.state,
      parts,
      bom: index.bom,
      warnings: index.warnings,
      copies: parts.reduce((n, p) => n + p.copies, 0)
    };
    const scores = new Map(parts.map((p) => [p, priority(p)]));
    const queue = parts.filter((p) => p.root !== null).sort((a, b) => scores.get(b)! - scores.get(a)!);
    const host = await TelosHost.create(this.canvas, this.fail, this.abort.signal);
    if (this.stopped) {
      host.dispose();
      return false;
    }
    this.host = host;
    host.attach(this.canvas.parentElement!);
    host.camera.orient([4, -6, 4], [0, 0, 1]);
    this.paint();
    this.workers = new StepWorkers(
      cad,
      index,
      queue,
      () => {
        this.state.done = this.workers!.done;
        this.state.deferred = this.workers!.deferred;
        this.maxDeferred = Math.max(this.maxDeferred, this.state.deferred);
        this.notify();
      },
      (part, mesh, error) => this.complete(part, mesh, error),
      this.fail
    );
    if (queue.length >= 8 && host.beforeFrame) {
      const bounds = inspectionBounds(this.outlines);
      this.stopVisibility = host.beforeFrame(() => this.scheduleView(host, bounds));
    }
    this.cad = undefined;
    this.workers.start(this.warm);
    this.warm = undefined;
    return true;
  }

  private scheduleView(host: TelosHost, bounds: ReturnType<typeof inspectionBounds>) {
    if (this.eager || this.state.done || this.stopped || this.state.isolated) return;
    const { viewProjection, width, height } = host.camera;
    const key = [width, height, ...viewProjection.elements].join(',');
    if (key !== this.cameraKey) {
      this.cameraKey = key;
      this.viewGeneration++;
      this.needsVisibility = true;
    }
    if (!this.needsVisibility || this.checking || !width || !height) return;
    this.needsVisibility = false;
    const pending = this.state.parts.filter((p) => p.state === 'waiting');
    if (!pending.length) return;
    const batch = visibilityBatch(bounds, new Set(pending.map((p) => p.id)), viewProjection, width, height);
    if (!this.visibleMeshes.length || !batch.rectangles.length) {
      this.workers?.defer(batch.deferred());
      return;
    }
    const generation = this.viewGeneration;
    this.checking = true;
    void host.queryVisibility(batch.rectangles).then((visible) => {
      this.checking = false;
      if (this.stopped || this.eager || this.state.isolated || this.state.done) return;
      // A later mesh only adds occluders. Camera/visibility changes invalidate the result.
      if (generation === this.viewGeneration) {
        if (visible) this.depthChecks++;
        this.workers?.defer(batch.deferred(visible));
      }
      if (this.needsVisibility) host.invalidate();
    });
  }

  loadAll() {
    this.eager = true;
    this.workers?.defer(new Set());
    if (this.state.paused) this.pause();
  }

  private complete(part: PreviewPart, mesh?: DisplayMeshDefinition, error?: unknown) {
    try {
      if (!mesh) throw error;
      if (!mesh.indices.length)
        throw Error(
          mesh.diagnostics?.[0]?.message ?? 'No display triangles. Check the original STEP geometry.'
        );
      const gaps = mesh.ranges.filter((r) => !r.triangleCount);
      // Preserve exact mesh coordinates for picks. The review selects parts,
      // so draw visible edge segments in one batch per instance.
      const strokes = packEdges(mesh);
      part.mesh = { ...mesh, edges: [] };
      this.outlinesByPart.set(
        part.id,
        strokes.length
          ? this.index!.occurrences.filter((o) => o.definitionId === part.id).map((o) => ({
              id: o.id,
              identity: { occurrenceId: o.id, definitionId: part.id },
              transform: o.transform,
              segments: true,
              points: strokes,
              color: [0.15, 0.18, 0.16, 1],
              widthPixels: 1.2
            }))
          : []
      );
      part.state = gaps.length ? 'partial' : 'ready';
      if (gaps.length)
        part.issue =
          gaps.length +
          ' unmeshed faces · ' +
          gaps.map((r) => r.faceId).join(', ') +
          ' · ' +
          (mesh.diagnostics?.[0]?.message ?? 'Inspect the original STEP file.');
    } catch (e) {
      if (this.stopped) return;
      part.state = 'failed';
      part.issue = e instanceof Error ? e.message : String(e);
    }
    this.state.done = this.workers!.done;
    this.state.deferred = this.workers!.deferred;
    // Present the first mesh and requested parts immediately, coalesce background updates.
    if (
      !this.canvas.dataset.firstMesh ||
      this.state.selected === part.id ||
      this.state.done ||
      (this.state.deferred && !this.state.parts.some((p) => p.state === 'loading')) ||
      this.state.paused
    )
      this.paint();
    else if (this.paintTimer === undefined)
      this.paintTimer = window.setTimeout(
        () => {
          try {
            this.paint();
          } catch (e) {
            this.fail(String(e));
          }
        },
        Math.max(0, 300 - (performance.now() - this.lastPaint))
      );
  }

  private notify() {
    this.update({ ...this.state });
  }

  private paint() {
    clearTimeout(this.paintTimer);
    this.paintTimer = undefined;
    const host = this.host;
    if (!host || !this.index || this.stopped) return;
    const selected = this.state.selected;
    const matches = (id?: string) => !this.state.isolated || id === selected;
    const definitions = this.state.parts.filter((p) => p.mesh && matches(p.id)).map((p) => p.mesh!);
    const scene = fromDisplayMesh({ definitions, occurrences: this.index.occurrences });
    const lines = this.outlines.filter(
      (l) => matches(l.identity.definitionId) && !this.lookup.get(l.identity.definitionId!)?.mesh
    );
    this.needsVisibility = true;
    this.visibleMeshes = scene.meshes;
    this.visibleOutlines = lines;
    host.setScene({
      ...scene,
      lines: [...lines, ...definitions.flatMap((d) => this.outlinesByPart.get(d.id) ?? [])]
    });
    this.highlight();
    if (!this.framed && (lines.length || scene.meshes.length)) {
      host.fit();
      this.framed = true;
    }
    this.canvas.dataset.unmeshedFaces = String(
      definitions.reduce((n, m) => n + m.ranges.filter((r) => !r.triangleCount).length, 0)
    );
    if (this.workers)
      this.canvas.dataset.scheduling = JSON.stringify({
        ...this.workers.stats(),
        depthChecks: this.depthChecks,
        maxDeferred: this.maxDeferred
      });
    this.canvas.dataset.outlines = String(lines.length);
    this.canvas.dataset.instances = String(scene.meshes.length);
    if (!this.canvas.dataset.firstMesh && scene.meshes.length)
      this.canvas.dataset.firstMesh = String(performance.now());
    this.lastPaint = performance.now();
    this.notify();
  }

  private highlight() {
    const selected = this.state.selected;
    const matches = ({ identity }: TelosMesh | TelosLine) =>
      !!selected &&
      identity.definitionId === selected &&
      (!this.occurrence || identity.occurrenceId === this.occurrence);
    this.host?.setHighlights(
      this.visibleMeshes.filter(matches).map((m) => ({ ...m, selected: true })),
      this.visibleOutlines.filter(matches).map((l) => ({ ...l, selected: true }))
    );
  }

  select(id?: string, occurrence?: string) {
    const wasIsolated = this.state.isolated;
    this.occurrence = occurrence;
    this.state.selected = id;
    if (wasIsolated) {
      this.state.isolated = !!id && !!(this.lookup.get(id)?.mesh || this.lookup.get(id)?.lines.length);
      this.limitToSelection();
    }
    this.workers?.select(id ? this.lookup.get(id) : undefined);
    if (wasIsolated) {
      this.paint();
      this.fit();
    } else {
      this.highlight();
      this.notify();
    }
  }
  pick(pixel: [number, number], surfaceOnly: boolean): TelosHit | null {
    return this.host?.picker.pick(pixel, surfaceOnly ? 'face' : 'auto') ?? null;
  }
  mark(points: number[][]) {
    const radius = (this.host?.camera.span ?? 1) * 0.006;
    const segments = points.length === 2 ? points.flat() : [];
    for (const p of points)
      for (let axis = 0; axis < 3; axis++)
        for (const sign of [-1, 1]) segments.push(...p.map((x, i) => (i === axis ? x + sign * radius : x)));
    this.host?.setDynamicLines(
      points.length
        ? [
            {
              id: 'measurement',
              identity: { occurrenceId: 'measurement' },
              points: segments,
              segments: true,
              color: [1, 0.67, 0.1, 1],
              depthMode: 'always-on-top',
              widthPixels: 2,
              pickable: false
            }
          ]
        : []
    );
  }
  get camera() {
    return this.host?.camera;
  }
  fit() {
    this.host?.fit();
  }
  private limitToSelection() {
    this.viewGeneration++;
    if (this.eager) return;
    if (this.state.isolated)
      this.workers?.defer(
        new Set(this.state.parts.filter((p) => p.id !== this.state.selected).map((p) => p.id))
      );
    else this.needsVisibility = true;
  }
  isolate() {
    this.state.isolated = !this.state.isolated;
    this.limitToSelection();
    this.paint();
    this.fit();
  }
  pause() {
    this.state.paused = !this.state.paused;
    this.notify();
    this.workers?.pause(this.state.paused);
  }
  dispose() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.paintTimer);
    this.stopVisibility?.();
    this.abort.abort();
    void this.warm?.then((cad) => cad?.terminate());
    this.workers?.dispose();
    this.cad?.terminate();
    this.host?.dispose();
  }
}
