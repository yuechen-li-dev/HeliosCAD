import type { DisplayMeshDefinition, StepOffsetGuide } from '@aetheris/cad';

export interface OffsetControl {
  guide: Pick<StepOffsetGuide, 'axis' | 'sign' | 'size' | 'anchor'>; rim: Rim;
  maximum?: number; label?: string; ratio?: number;
  size: number; minimum: number; step: number; invalid: boolean;
  change(size: number): void;
}
export const rounded = (v: number) => Number(v.toFixed(6));
export const snapSize = (v: number, step: number, minimum: number) =>
  rounded(Math.max(Math.ceil(minimum / step - 1e-8), Math.round(v / step)) * step);

type Rim = [number[], number[]][];
// Display only. Cancel paired triangle edges to trace all trims, including openings.
// Imported plane frames carry no perimeter. The kernel owns every travel limit.
export function previewRim(def: DisplayMeshDefinition | undefined, face: string): Rim {
  if (!def) return [];
  const { positions, indices } = def;
  const edges = new Map<string, [number, number]>();
  const point = (i: number) => Array.from(positions.subarray(i * 3, i * 3 + 3));
  for (const r of def.ranges) {
    if (r.faceId !== face) continue;
    for (let i = r.startTriangle * 3; i < (r.startTriangle + r.triangleCount) * 3; i += 3) {
      for (let j = 0; j < 3; ++j) {
        const a = indices[i + j], b = indices[i + (j + 1) % 3];
        const key = Math.min(a, b) + ':' + Math.max(a, b);
        if (!edges.delete(key)) edges.set(key, [a, b]);
      }
    }
  }
  return Array.from(edges.values(), ([a,b]) => [point(a), point(b)]);
}
