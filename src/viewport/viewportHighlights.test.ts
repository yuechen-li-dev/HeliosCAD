import { expect, it, vi } from 'vitest';
import type { TelosMesh, TelosLine } from '@aetheris/three-telos';
import { ViewportHighlights } from './viewportHighlights';

it('isolates shared topology by occurrence and clears hover without disturbing measurements', () => {
  const setHighlights = vi.fn();
  const definition = { id: 'box', positions: [], normals: [], indices: [],
    ranges: [{ startTriangle: 2, triangleCount: 2, faceId: 'face:2' }] };
  const meshes: TelosMesh[] = ['A', 'B', 'C'].map(occurrenceId => ({
    identity: { occurrenceId }, definition,
    material: { baseColor: [1,1,1], roughness: .5, metallic: 0, opacity: 1 },
  }));
  const lines = meshes.map(({ identity }) => ({ identity: { ...identity, edgeId: 'edge:7' },
    points: [0,0,0, 1,0,0], id: identity.occurrenceId }));
  const overlay = new ViewportHighlights({ setHighlights }, { meshes, lines, fields: [] });
  const witness: TelosLine = { id: 'distance', points: [1,1,1, 2,2,2], identity: { occurrenceId: 'witness' } };
  const count = overlay.select([{ occurrenceId: 'A', topologyId: 'face:2' },
    { occurrenceId: 'B', topologyId: 'edge:7' }], new Set(['A','B','C']), [witness]);
  expect(count).toEqual({ edges: 1, faces: 1 });
  overlay.pointAt('C');
  overlay.pointAt('C');
  expect(setHighlights).toHaveBeenCalledTimes(2);
  overlay.pointAt();
  const [faces, strokes] = setHighlights.mock.lastCall!;
  expect(faces).toMatchObject([{ identity: { occurrenceId: 'A' }, triangleRange: definition.ranges[0] }]);
  expect(strokes).toMatchObject([{ identity: { occurrenceId: 'B' }, selected: true },
    { identity: { occurrenceId: 'B' }, widthPixels: 10 }, witness]);
  expect(lines[1]).not.toHaveProperty('selected');
  overlay.select([], new Set(), []);
  expect(setHighlights).toHaveBeenLastCalledWith([], []);
});
