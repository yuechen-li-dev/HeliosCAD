import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kernel } from '../test/kernel';

/**
 * The Concepts button is enabled by the wires the compiler sends with each definition. Most parts draw with a
 * `Concept Struct` layout (Rect2, Point2, Circle2…), not Concept-contract values, so those guides must come through.
 */
describe('construction concepts', () => {
  it('a layout on XZ arrives as guide wires in its plane, and a Profile outline does not', async () => {
    const cad = await kernel();
    const source = readFileSync('fixtures/showcase/basic-bracket/bracket.firmament', 'utf8');
    const { model, diagnostics } = await cad.compile(source, { sourceName: 'bracket.firmament' });
    expect(diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const wires = model!.mesh.definitions.flatMap(d => d.concepts ?? []);
    expect(wires.filter(w => w.kind === 'Guide').map(w => w.id).sort()).toEqual([
      'layout.foot.Bottom', 'layout.foot.Left', 'layout.foot.Right', 'layout.foot.Top',
      'layout.upright.Bottom', 'layout.upright.Left', 'layout.upright.Right', 'layout.upright.Top']);
    // on XZ: every guide point has y = 0.
    for (const wire of wires) for (let i = 1; i < wire.points.length; i += 3) expect(Math.abs(wire.points[i])).toBeLessThan(1e-9);
    expect(wires.some(w => w.kind === 'Point' && w.owner === 'layout.heel')).toBe(true);
  });
});
