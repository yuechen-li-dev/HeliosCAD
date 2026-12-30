import type { TelosHost, TelosLine, TelosMesh, TelosScene } from '@aetheris/three-telos';

interface Target { occurrenceId?: string | null; topologyId: string }

// Face and edge IDs are definition-local. Resolve the occurrence first, including
// field proxies that only become GPU meshes when a face is highlighted.
export class ViewportHighlights {
  private readonly parts = new Map<string, { meshes: TelosMesh[]; lines: TelosLine[] }>();
  private readonly faces: TelosMesh[] = [];
  private readonly edges: TelosLine[] = [];
  private readonly hover: { mesh?: TelosMesh; line?: TelosLine } = {};
  private witnesses: TelosLine[] = [];

  constructor(private readonly host: Pick<TelosHost, 'setHighlights'>, scene: TelosScene) {
    const part = (id: string) => {
      let entry = this.parts.get(id);
      if (!entry) this.parts.set(id, entry = { meshes: [], lines: [] });
      return entry;
    };
    for (const mesh of scene.meshes) if (!mesh.overlay) part(mesh.identity.occurrenceId).meshes.push(mesh);
    for (const field of scene.fields) if (field.proxy)
      part(field.identity.occurrenceId).meshes.push({ ...field, definition: field.proxy });
    for (const line of scene.lines) if (!line.overlay && line.identity.edgeId !== undefined)
      part(line.identity.occurrenceId).lines.push(line);
  }

  select(targets: Target[], selectedIds: Set<string>, witnesses: TelosLine[]) {
    this.faces.length = this.edges.length = 0;
    this.witnesses = witnesses;
    const selected = new Set<TelosLine>();
    for (const { occurrenceId, topologyId } of targets) {
      for (const id of occurrenceId ? [occurrenceId] : selectedIds) {
        const part = this.parts.get(id);
        if (!part) continue;
        if (topologyId.startsWith('edge:')) {
          for (const line of part.lines) if (String(line.identity.edgeId) === topologyId) selected.add(line);
        } else {
          for (const mesh of part.meshes) for (const range of mesh.definition.ranges ?? [])
            if (String(range.faceId) === topologyId)
              this.faces.push({ ...mesh, triangleRange: range, selected: true, visible: true });
        }
      }
    }
    for (const line of selected) {
      this.edges.push({ ...line, visible: true, selected: true, widthPixels: 4 },
        { ...line, visible: true, selected: false, depthMode: 'always-on-top', widthPixels: 10, color: [1, .68, .12, .25] });
    }
    this.draw();
    return { edges: selected.size, faces: this.faces.length };
  }

  pointAt(occurrenceId?: string, edgeId?: string | number) {
    const part = occurrenceId ? this.parts.get(occurrenceId) : undefined;
    const mesh = edgeId === undefined ? part?.meshes[0] : undefined;
    const line = edgeId !== undefined ? part?.lines.find(l => l.identity.edgeId === edgeId) : undefined;
    if (mesh === this.hover.mesh && line === this.hover.line) return;
    this.hover.mesh = mesh;
    this.hover.line = line;
    this.draw();
  }

  private draw() {
    const { mesh, line } = this.hover;
    this.host.setHighlights(
      mesh ? [{ ...mesh, hovered: true }, ...this.faces] : this.faces,
      [...(line ? [{ ...line, widthPixels: 3, color: [.2, .85, 1, 1] }] : []), ...this.edges, ...this.witnesses],
    );
  }
}
