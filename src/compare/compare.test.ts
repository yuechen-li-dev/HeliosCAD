import { describe, expect, it } from 'vitest';
import type { DisplayMeshDefinition, RevisionChange } from '@aetheris/cad';
import { bounds, markedFaces, paint } from './compareStage';
import { grouped, sourceHunks } from './revisions';

const change = (id: string, subject: RevisionChange['subject'], facesBefore: string[], facesAfter: string[]): RevisionChange =>
  ({ id, subject, kind: 'Changed', feature: id, summary: '', before: 'a', after: 'b', facesBefore, facesAfter, at: null });
const mesh = { id: 'after', identity: 'after', positions: Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5]), normals: new Float64Array(12),
  indices: Uint32Array.from([0, 1, 2, 0, 1, 2, 0, 1, 2, 1, 2, 3]), ranges: ['face:1', 'face:2', 'face:3', 'face:4'].map((faceId, i) => ({ faceId, startTriangle: i, triangleCount: 1 })) } as unknown as DisplayMeshDefinition;

describe('marking faces', () => {
  it('draws every triangle once and tells the chosen change from the others', () => {
    const marked = markedFaces([change('C1', 'Hole', [], ['face:2']), change('C2', 'Flat', [], ['face:4'])], 'C2', 'after');
    const draws = paint(mesh, 'after', marked);
    expect(draws.map(d => [d.triangleRange!.startTriangle, d.triangleRange!.triangleCount])).toEqual([[0, 1], [1, 1], [2, 1], [3, 1]]);
    expect(new Set(draws.map(d => d.material.baseColor.join())).size).toBe(3);
    expect(paint(mesh, 'after', new Map()).map(d => d.triangleRange!.triangleCount)).toEqual([4]);
    expect(paint(mesh, 'after', marked, true)).toHaveLength(2);
  });
  it('frames the faces of one change', () => expect(bounds(mesh, new Set(['face:4']))).toEqual([[0, 0, 0], [5, 5, 5]]));
});

it('puts every change under one heading, holes before tolerances', () =>
  expect(grouped([change('C1', 'Tolerance', [], []), change('C2', 'Hole', [], []), change('C3', 'Slot', [], [])]).map(g => [g.title, g.changes.length]))
    .toEqual([['Holes and slots', 2], ['Datums and tolerances', 1]]));

describe('source hunks', () => {
  const text = (lines: string[]) => lines.join('\n');
  const base = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
  const diff = (a: string, b: string) => sourceHunks({ root: 'a', documents: { a, same: 'x' } }, { root: 'a', documents: { a: b, same: 'x' } });
  it('shows an edit with three lines round it and its own line numbers', () => {
    const [hunk, ...rest] = diff(text(base), text([...base.slice(0, 9), 'new', ...base.slice(10)]));
    expect(rest).toEqual([]);
    expect(hunk.lines.map(l => l.sign).join('')).toBe('   -+   ');
    expect(hunk.lines[3]).toEqual({ sign: '-', text: 'line 10', before: 10 });
    expect(hunk.lines.at(-1)).toEqual({ sign: ' ', text: 'line 13', before: 13, after: 13 });
  });
  it('keeps distant edits apart and rebuilds both texts', () => {
    const after = ['top', ...base.slice(0, 20), 'mid', ...base.slice(22)];
    const hunks = diff(text(base), text(after));
    expect(hunks).toHaveLength(2);
    for (const line of hunks.flatMap(h => h.lines)) {
      if (line.before) expect(base[line.before - 1]).toBe(line.text);
      if (line.after) expect(after[line.after - 1]).toBe(line.text);
    }
  });
  it('shows an added document whole and nothing for equal ones', () => {
    expect(sourceHunks({ root: 'a', documents: { a: 'x' } }, { root: 'a', documents: { a: 'x', b: '1\n2' } })).toMatchObject([{ document: 'b', lines: [{ sign: '+' }, { sign: '+' }] }]);
    expect(diff('x', 'x')).toEqual([]);
  });
});
