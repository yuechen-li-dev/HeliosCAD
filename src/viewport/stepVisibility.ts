import { Box3, Matrix4, Vector3, Vector4 } from 'three';
import type { TelosLine } from '@aetheris/three-telos';

// Chords are a loading hint, never an engineering bound. Keep uncertain,
// near-plane and unindexed parts eager. Any visible copy needs the definition.
export function inspectionBounds(lines: readonly TelosLine[]) {
  const local = new Map<string, Box3>();
  return lines.map((line) => {
    const id = line.identity.definitionId!;
    let box = local.get(id);
    if (!box) {
      box = new Box3().setFromArray(line.points);
      const span = box.getSize(new Vector3()).length();
      box.expandByScalar(span * 0.025);
      local.set(id, box);
    }
    return { id, box, transform: new Matrix4().fromArray(line.transform ?? new Matrix4().elements) };
  });
}

export function visibilityBatch(
  bounds: ReturnType<typeof inspectionBounds>,
  pending: ReadonlySet<string>,
  view: Matrix4,
  width: number,
  height: number
) {
  const candidates = new Set<string>();
  const eager = new Set<string>();
  const ids: string[] = [];
  const rectangles: number[] = [];
  const matrix = new Matrix4(),
    corner = new Vector4();
  for (const { id, box, transform } of bounds) {
    if (!pending.has(id) || eager.has(id)) continue;
    candidates.add(id);
    matrix.multiplyMatrices(view, transform);
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity,
      z = Infinity;
    for (let i = 0; i < 8; i++) {
      corner
        .set((i & 1 ? box.max : box.min).x, (i & 2 ? box.max : box.min).y, (i & 4 ? box.max : box.min).z, 1)
        .applyMatrix4(matrix);
      if (corner.w <= 0 || corner.z <= 0) {
        eager.add(id);
        break;
      }
      const x = corner.x / corner.w,
        y = corner.y / corner.w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      z = Math.min(z, corner.z / corner.w);
    }
    if (eager.has(id)) continue;
    if (!Number.isFinite(x0 + x1 + y0 + y1 + z) || x0 >= x1 || y0 >= y1) {
      eager.add(id);
      continue;
    }
    const dx = 2 / width,
      dy = 2 / height;
    if (x0 > 1 + dx || x1 < -1 - dx || y0 > 1 + dy || y1 < -1 - dy) continue;
    ids.push(id);
    rectangles.push(x0 - dx, y0 - dy, x1 + dx, y1 + dy, Math.max(0, z - 1e-7));
  }
  return {
    rectangles: new Float32Array(rectangles),
    deferred(visible?: readonly boolean[]) {
      const hidden = new Set(candidates);
      for (const id of eager) hidden.delete(id);
      ids.forEach((id, i) => {
        if (visible?.[i] !== false) hidden.delete(id);
      });
      return hidden;
    }
  };
}
