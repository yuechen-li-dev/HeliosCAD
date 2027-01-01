import type { DisplayMeshDefinition, RevisionChange, RevisionComparison } from '@aetheris/cad';
import { TelosHost, type TelosLine, type TelosMesh } from '@aetheris/three-telos';
import { HELIOS_PRESENTATIONS } from '../viewport/presentation';
import type { ThemeName } from '../app/types';
import type { Side } from './revisions';

export type Layout = 'split' | 'overlay';
const plain = { baseColor: [.5, .52, .5, 1], roughness: .62, metallic: 0, opacity: 1 };
// Linear light. Red and green differ in brightness too, so the pair survives red-green colour blindness.
const marks = {
  before: { quiet: [.62, .3, .24, 1], chosen: [.72, .06, .03, 1] },
  after: { quiet: [.25, .56, .4, 1], chosen: [.01, .42, .17, 1] },
};

/** Which faces of one side carry a mark, and whether they belong to the chosen change. */
export function markedFaces(changes: readonly RevisionChange[], chosen: string | undefined, side: Side) {
  const marked = new Map<string, boolean>();
  for (const change of changes) for (const face of side === 'before' ? change.facesBefore : change.facesAfter)
    marked.set(face, (marked.get(face) ?? false) || change.id === chosen);
  return marked;
}

/** The side's faces as draws over one shared mesh: unmarked runs joined, each marked face in its colour. */
export function paint(definition: DisplayMeshDefinition, side: Side, marked: ReadonlyMap<string, boolean>, onlyMarked = false): TelosMesh[] {
  const draws: TelosMesh[] = [];
  const draw = (startTriangle: number, triangleCount: number, color?: number[]) => {
    if (triangleCount) draws.push({ definition, identity: { occurrenceId: `${side}:${draws.length}`, definitionId: definition.id },
      material: color ? { ...plain, baseColor: color } : plain, triangleRange: { startTriangle, triangleCount } });
  };
  let start = 0, end = 0;
  for (const range of [...definition.ranges].sort((a, b) => a.startTriangle - b.startTriangle)) {
    const chosen = marked.get(String(range.faceId));
    if (chosen === undefined) { end = range.startTriangle + range.triangleCount; continue; }
    if (!onlyMarked) draw(start, end - start);
    draw(range.startTriangle, range.triangleCount, marks[side][chosen ? 'chosen' : 'quiet']);
    start = end = range.startTriangle + range.triangleCount;
  }
  if (!onlyMarked) draw(start, end - start);
  return draws;
}

function outline(definition: DisplayMeshDefinition): TelosLine[] {
  const points: number[] = [];
  for (const edge of definition.edges ?? []) {
    for (let i = 1; i < edge.points.length; i++) points.push(...edge.points[i - 1], ...edge.points[i]);
    if (edge.closed && edge.points.length > 2) points.push(...edge.points[edge.points.length - 1], ...edge.points[0]);
  }
  return points.length ? [{ id: definition.id, identity: { occurrenceId: definition.id, definitionId: definition.id }, points: Float32Array.from(points), segments: true, color: [.12, .15, .13, 1], widthPixels: 1.1 }] : [];
}

/** The box round some faces of a mesh, as [minimum, maximum]. */
export function bounds(definition: DisplayMeshDefinition, faces?: ReadonlySet<string>) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const range of definition.ranges) {
    if (faces && !faces.has(String(range.faceId))) continue;
    for (let i = range.startTriangle * 3; i < (range.startTriangle + range.triangleCount) * 3; i++) for (let k = 0; k < 3; k++) {
      const v = definition.positions[definition.indices[i] * 3 + k];
      low[k] = Math.min(low[k], v); high[k] = Math.max(high[k], v);
    }
  }
  return [low, high] as const;
}
function join(...boxes: (readonly [number[], number[]])[]) {
  return [0, 1].map(s => [0, 1, 2].map(k => (s ? Math.max : Math.min)(...boxes.map(b => b[s][k])))) as [number[], number[]];
}

/** Two linked viewports: turning, moving or zooming one does the same to the other. */
export class CompareStage {
  private readonly lines: Record<Side, TelosLine[]>;
  private readonly seen = { before: '', after: '' };
  private chosen?: RevisionChange;
  private layout: Layout = 'split';
  private constructor(private readonly hosts: Record<Side, TelosHost>, private readonly report: RevisionComparison) {
    this.lines = { before: outline(report.mesh.before), after: outline(report.mesh.after) };
    for (const [from, to] of [['before', 'after'], ['after', 'before']] as const) hosts[from].beforeFrame(() => this.follow(from, to));
  }

  static async create(canvases: Record<Side, HTMLCanvasElement>, report: RevisionComparison, fail: (message: string) => void, signal: AbortSignal, theme: ThemeName = 'bronze-age') {
    const made: TelosHost[] = [];
    try {
      for (const side of ['before', 'after'] as const) {
        const host = await TelosHost.create(canvases[side], fail, signal);
        made.push(host); signal.throwIfAborted();
        host.setPresentation(HELIOS_PRESENTATIONS[theme]); host.grid = false;
        host.attach(canvases[side].parentElement!); host.camera.mode = 'orthographic'; host.camera.orient([4, -6, 4], [0, 0, 1]);
      }
    } catch (error) { made.forEach(h => h.dispose()); throw error; }
    const stage = new CompareStage({ before: made[0], after: made[1] }, report);
    stage.show(undefined, 'split'); stage.fit();
    return stage;
  }

  // Only the view that moved leads. Comparing with its own last frame keeps a stale one from pulling the other back.
  private follow(from: Side, to: Side) {
    const a = this.hosts[from].camera;
    const key = [a.position, a.target, a.up].flatMap(v => [v.x, v.y, v.z]).concat(a.span, a.near, a.far).join();
    if (key === this.seen[from]) return;
    this.seen[from] = this.seen[to] = key;
    const b = this.hosts[to].camera;
    b.position.copy(a.position); b.target.copy(a.target); b.up.copy(a.up);
    b.mode = a.mode; b.fov = a.fov; b.span = a.span; b.near = a.near; b.far = a.far;
    b.update(); this.hosts[to].invalidate();
  }

  show(change: RevisionChange | undefined, layout: Layout) {
    this.chosen = change; this.layout = layout;
    const { before, after } = this.report.mesh, marked = (side: Side) => markedFaces(this.report.changes, change?.id, side);
    const old = paint(before, 'before', marked('before'), layout === 'overlay');
    const now = paint(after, 'after', marked('after'));
    this.hosts.before.setScene({ meshes: old, lines: this.lines.before, fields: [] });
    // Overlaid, the faces that went away show through the new part: a closed hole is inside solid material now.
    this.hosts.after.setScene({ meshes: layout === 'overlay' ? [...now, ...old.map(mesh => ({ ...mesh, depthMode: 'always-on-top' as const }))] : now, lines: this.lines.after, fields: [] });
  }

  fit() { this.frame(join(bounds(this.report.mesh.before), bounds(this.report.mesh.after)), 0); }

  /** Bring the chosen change close, with enough round it to see where on the part it is. */
  focus() {
    if (!this.chosen) return;
    const sets = [['before', this.chosen.facesBefore], ['after', this.chosen.facesAfter]] as const;
    const boxes = sets.filter(([, faces]) => faces.length).map(([side, faces]) => bounds(this.report.mesh[side], new Set(faces)));
    if (!boxes.length || boxes.some(b => !Number.isFinite(b[0][0]))) { this.fit(); return; }
    const whole = join(bounds(this.report.mesh.before), bounds(this.report.mesh.after));
    this.frame(join(...boxes), Math.hypot(...whole[1].map((v, k) => v - whole[0][k])) * .12);
  }

  private frame([low, high]: [number[], number[]], margin: number) {
    const [from, to]: [Side, Side] = this.layout === 'overlay' ? ['after', 'before'] : ['before', 'after'];
    const lead = this.hosts[from];
    lead.camera.fit(low.map(v => v - margin), high.map(v => v + margin)); lead.invalidate();
    this.follow(from, to);
  }

  dispose() { this.hosts.before.dispose(); this.hosts.after.dispose(); }
}
