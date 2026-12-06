import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { kernel } from '../test/kernel';
import { freshSelectionName, keyedHole, namedSelection } from './keyedSelection';

/**
 * The keyed hole and Compose-top flows against the compiler: what the browser tests check after a click, without the
 * browser. The clicks themselves stay in the e2e tests.
 */
const sourceName = 'keyed-mounts.firmament';
const source = readFileSync(`fixtures/selection/${sourceName}`, 'utf8');

describe('keyed mounts against the kernel', () => {
  it('offers click placement on the Compose plate top, written as the Base top selector', async () => {
    const cad = await kernel();
    const { model } = await cad.compile(source, { sourceName });
    const supported = model!.mesh.definitions.flatMap(d => d.ranges).filter(range => range.support);
    expect(supported.map(range => range.selector)).toContain('face(Stock.Top)');
    const top = supported.find(range => range.selector === 'face(Stock.Top)')!;
    expect(top.support!.origin).toEqual([0, 0, 8]);
    expect(top.support!.excludedDisks).toHaveLength(2);
    // What the hole panel writes for a click at (0, 8) builds.
    const hole = source.replace('Pattern mounts over sites', 'Hole<Shaft> clicked { On: face(Stock.Top); Center: Point2(0mm, 8mm); Diameter: 4mm; End: ThroughAll }\n        Pattern mounts over sites');
    const built = await cad.compile(hole, { sourceName });
    expect(built.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  });

  it('names a picked Pattern hole as a Selection and admits its entry round', async () => {
    const cad = await kernel();
    const { model } = await cad.compile(source, { sourceName });
    const projection = await cad.language.patterns(source, { sourceName, sourceRevision: '1' });
    const wall = model!.mesh.definitions.flatMap(d => d.ranges).find(range => range.semanticTopologyId?.startsWith('material:hole:Plate.mounts_left:wall:'))!;
    const found = keyedHole(projection, wall.semanticEntityId!);
    expect(found?.reference).toBe('mounts.left');
    const name = freshSelectionName(source, found!.reference);
    const outline = await cad.language.outline(source, { sourceName, sourceRevision: '1' });
    const plate = outline.nodes.find(node => node.id === found!.patternNode)!.parentId!;
    const parent = outline.nodes.find(node => node.id === plate)!.parentId;
    const edit = await cad.language.edit(source, [{ kind: 'insertDeclaration', parent, after: plate, source: `Selection ${name} = ${found!.reference}` }], { sourceName, sourceRevision: '1' });
    expect(namedSelection(edit.text, found!.reference)).toBe('leftBore');
    const named = await cad.compile(edit.text, { sourceName });
    expect(named.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const admission = await named.model!.selectionFinishAdmission('fillet', 'Plate', 'leftBore.Entry');
    expect(admission).toMatchObject({ admitted: true, probeMm: 0.05 });
  });
});
