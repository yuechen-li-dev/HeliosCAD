import { describe, expect, it } from 'vitest';
import type { LanguageOutline, OutlineNode, SelectionDescription } from '@aetheris/cad';
import { hostProfile, placementAxes, placementValue, resolveCenter } from './holeIntent';

const outline = { nodes: [
  { kind: 'Static', parentId: 'part', name: 'span', value: { text: '20mm' } },
  { kind: 'Profile', parentId: 'other', name: 'section', id: 'wrong' },
  { kind: 'Profile', parentId: 'part', name: 'section', id: 'right' },
] } as unknown as LanguageOutline;
function body(kind: string, fields: Record<string, string>) {
  return { kind, name: 'stock', parentId: 'part',
    fields: Object.entries(fields).map(([name, text]) => ({ name, text })) } as unknown as OutlineNode;
}
function face(selector: string, min = 0, max = 20) {
  return { selector, support: { x: [1, 0, 0], y: [0, 1, 0],
    boundary: [[min, min], [max, min], [max, max], [min, max]] } } as unknown as SelectionDescription;
}
const side = 'face(stock.Side("wall"))';
const extrusion = body('Extrude', { profile: 'section', to: 'span', from: '0mm' });

describe('hole placement intent', () => {
  it('uses the actual extrusion axis even on a square and binds only the host profile', () => {
    expect(hostProfile(outline, extrusion)?.id).toBe('right');
    const axes = placementAxes(outline, extrusion, face(side), [0, -1, 0]);
    expect(axes.map(a => a.axis)).toEqual([1]);
    expect(resolveCenter(['8', '17'], ['absolute', 'center'], axes)).toEqual({
      point: 'Point2(8mm, span / 2)', coordinates: ['8', '10'],
    });
    expect(placementValue(axes[0], 'high', 12)).toBe('8');
    expect(resolveCenter(['8', '8'], ['absolute', 'high'], axes).point).toBe('Point2(8mm, span - 8mm)');
  });

  it('uses the full extrusion interval when the start is displaced', () => {
    const stock = body('Extrude', { from: '2mm', to: 'span' });
    const axes = placementAxes(outline, stock, face(side, 0, 18), [1, 0, 0]);
    expect(resolveCenter(['5', '7'], ['center', 'absolute'], axes)).toEqual({
      point: 'Point2((span - 2mm) / 2, 7mm)', coordinates: ['9', '7'],
    });
  });

  it('keeps both offsets relative to a centered box as the pointer moves', () => {
    const box = body('Box', { size: '[span, span, 6mm]' });
    const axes = placementAxes(outline, box, face('face(+Z)', -10, 10));
    const values = axes.map(a => placementValue(a, a.axis ? 'high' : 'low', a.axis ? 5 : -6));
    expect(values).toEqual(['4', '5']);
    expect(resolveCenter(values, ['low', 'high'], axes)).toEqual({
      point: 'Point2(-span / 2 + 4mm, span / 2 - 5mm)', coordinates: ['-6', '5'],
    });
  });

  it('keeps literal placement when provenance, support or extent is uncertain', () => {
    expect(placementAxes(outline, extrusion, face(side))).toEqual([]);
    expect(placementAxes(outline, extrusion, face(side, 0, 18), [1, 0, 0])).toEqual([]);
    expect(placementAxes(outline, extrusion, face('face(other.Side("wall"))'), [1, 0, 0])).toEqual([]);
    expect(placementAxes(outline, body('Extrude', { to: '20mm' }), face(side), [1, 0, 0])).toEqual([]);
    expect(placementAxes(outline, body('Extrude', { to: 'unknown' }), face(side), [1, 0, 0])).toEqual([]);
    expect(resolveCenter(['2.1234567', '7'], ['absolute', 'absolute'], []).point).toBe('Point2(2.1234567mm, 7mm)');
  });
});
