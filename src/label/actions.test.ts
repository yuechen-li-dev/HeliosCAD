import { describe, expect, it } from 'vitest';
import type { LanguageOutline, SelectionDescription } from '@aetheris/cad';
import { recognizedHoles } from './holes';
import { checkValues, emitDeclarations, labelActions, labelOperations, nextDatumLetter, pmiRecords, promotion, actionOperations, type LabelDatum } from './actions';
import type { LabelFace } from './geometry';
import { defaultGrid, fitAllowances, roundTo } from './fits';

const pick = (id: number, extra: Partial<SelectionDescription> = {}): SelectionDescription => ({
  semanticEntityId: 'part', faceId: `face:${id}`, occurrenceId: 'occ', definitionId: 'def', semanticTopologyId: null, topologyKind: 'Face',
  outputRole: null, originFeature: null, selector: `part.face("#${id}")`, sourceAddressability: 'ImportedStable', selectorReason: null,
  source: null, buildRevision: 1, sourceAddressable: true, ...extra,
});
const face = (id: number, kind: 'Plane' | 'Cylinder', direction: number[], diameterMm: number | null = null, point = [0, 0, 0]): LabelFace => ({
  selector: `part.face("#${id}")`, occurrenceId: 'occ', faceId: `face:${id}`, surfaceKind: kind, diameterMm, direction, point, pointNormal: direction,
});
const node = (id: string, kind: string, name: string | null, parentId: string | null, fields: Record<string, string> = {}) => ({
  id, kind, variant: null, modifiers: [], name, occurrence: false, parentId, order: 0, span: { start: 0, length: 0 }, nameSpan: null, schemaId: null,
  parameters: [], fields: Object.entries(fields).map(([name, text]) => ({ name, text, span: { start: 0, length: 0 } })), children: [],
}) as unknown as LanguageOutline['nodes'][number];
const outline = (...nodes: LanguageOutline['nodes']): LanguageOutline => ({ version: 'firmament-outline/1', document: 'm', revision: '1',
  nodes: [node('m', 'Model', 'Part', null), ...nodes], edges: [], externals: [], diagnostics: [] });

const z = [0, 0, 1], x = [1, 0, 0];
const datumA: LabelDatum = { name: 'A', selector: 'part.face("#1")', face: face(1, 'Plane', z), nodeId: 'a' };
const withA = outline(node('p', 'Pmi', null, 'm'), node('a', 'Datum', 'A', 'p', { target: 'part.face("#1")' }));

describe('label actions', () => {
  it('offers a datum, flatness and the orientation that holds for one plane', () => {
    const { actions } = labelActions([pick(2)], [face(2, 'Plane', [0, 0, -1])], [datumA], withA);
    expect(actions.map(a => a.id)).toEqual(['datum', 'flatness', 'parallelism', 'perpendicularity', 'angularity', 'surface-profile', 'line-profile',
      'straightness', 'circular-runout', 'total-runout']);
    expect(actions.find(a => a.id === 'angularity')!.disabled).toMatch(/No datum plane is at an angle/);
    expect(actions.find(a => a.id === 'surface-profile')!.disabled).toBeNull();
    expect(actions.find(a => a.id === 'total-runout')!.disabled).toMatch(/datum axis square to this face/);
    expect(actions[0]!.title).toBe('Datum B');
    expect(actions.find(a => a.id === 'parallelism')!.disabled).toBeNull();
    expect(actions.find(a => a.id === 'parallelism')!.defaultDatums).toEqual(['A']);
    expect(actions.find(a => a.id === 'perpendicularity')!.disabled).toMatch(/No datum plane is perpendicular/);
  });
  it('puts perpendicularity first for a side face', () => {
    const { actions } = labelActions([pick(3)], [face(3, 'Plane', x)], [datumA], withA);
    expect(actions.slice(2, 5).map(a => a.id)).toEqual(['perpendicularity', 'parallelism', 'angularity']);
  });
  it('refuses a second datum on the same face and orientation without datums', () => {
    const { actions } = labelActions([pick(1)], [datumA.face], [datumA], withA);
    expect(actions[0]!.disabled).toBe('This face is already datum A.');
    const bare = labelActions([pick(5)], [face(5, 'Plane', z)], [], outline()).actions;
    expect(bare.find(a => a.id === 'parallelism')!.disabled).toMatch(/Declare a datum first/);
  });
  it('offers a hole its diameter, position and axis perpendicularity', () => {
    const { actions } = labelActions([pick(9, { diameterMm: 6.6002 })], [face(9, 'Cylinder', z, 6.6002)], [datumA], withA);
    expect(actions.map(a => a.id)).toEqual(['diameter', 'position', 'axis-perpendicularity', 'axis-parallelism', 'axis-angularity', 'cylindricity', 'roundness',
      'axis-straightness', 'circular-runout', 'total-runout', 'surface-profile', 'datum', 'recognize', 'reference']);
    expect(actions.find(a => a.id === 'axis-parallelism')!.disabled).toMatch(/No datum plane runs along this axis/);
    expect(actions.find(a => a.id === 'circular-runout')!.disabled).toMatch(/make another diameter on it a datum/);
    expect(actions[0]!.measured).toBe(6.6002);
    expect(actions[2]!.disabled).toBeNull();
    const tilted = labelActions([pick(9)], [face(9, 'Cylinder', x, 6)], [datumA], withA).actions;
    expect(tilted[2]!.disabled).toMatch(/not perpendicular to this axis|No datum plane/);
  });
  it('offers the distance between two parallel planes first, measured', () => {
    const { actions } = labelActions([pick(2), pick(7)], [face(2, 'Plane', z, null, [0, 0, 24.9973]), face(7, 'Plane', [0, 0, -1])], [], outline());
    const distance = actions[0]!;
    expect(distance.id).toBe('distance');
    expect(distance.measured).toBeCloseTo(24.9973, 9);
    expect(emitDeclarations(distance, { name: 'Thickness', nominal: 25, plus: 0.1, minus: 0.1 })).toEqual([
      'Distance Thickness { between: [part.face("#2"), part.face("#7")] value: 25mm tolerance: PlusMinus(0.1mm, 0.1mm) }']);
    const written = outline(node('p', 'Pmi', null, 'm'), node('d', 'Distance', 'Thickness', 'p', { between: '[part.face("#7"), part.face("#2")]' }));
    expect(labelActions([pick(2), pick(7)], [face(2, 'Plane', z, null, [0, 0, 25]), face(7, 'Plane', [0, 0, -1])], [], written).actions[0]!.disabled)
      .toBe('Thickness already sets this distance; edit it instead.');
  });
  it('offers a distance from a parallel datum plane', () => {
    const { actions } = labelActions([pick(2)], [face(2, 'Plane', z, null, [5, 5, 12.5])], [datumA], withA);
    const distance = actions.find(a => a.id === 'distance')!;
    expect(distance.title).toBe('Distance from A 12.500');
    expect(distance.between).toEqual(['part.face("#1")', 'part.face("#2")']);
  });
  it('makes a cylinder a datum axis', () => {
    const { actions } = labelActions([pick(9)], [face(9, 'Cylinder', z, 6)], [], outline());
    expect(emitDeclarations(actions.find(a => a.id === 'datum')!, { name: 'A' })).toEqual(['Datum A { target: part.face("#9") }']);
  });
  it('makes the second of two parallel planes a datum for parallelism', () => {
    const { actions } = labelActions([pick(2), pick(7)], [face(2, 'Plane', z), face(7, 'Plane', [0, 0, -1])], [], outline());
    const parallelism = actions[1]!;
    expect(parallelism.id).toBe('parallelism');
    expect(parallelism.newDatum).toEqual({ selector: 'part.face("#7")', letter: 'A' });
    expect(actions[2]!.disabled).toMatch(/not perpendicular/);
    expect(emitDeclarations(parallelism, { name: 'TopParallel', tolerance: 0.05, datumRefs: ['A'] })).toEqual([
      'Datum A { target: part.face("#7") }',
      'Parallelism TopParallel { target: part.face("#2") tolerance: 0.05mm datumRefs: [A] }',
    ]);
  });
  it('does not offer parallelism for faces 2 degrees apart', () => {
    const tilt = [Math.sin(2 * Math.PI / 180), 0, Math.cos(2 * Math.PI / 180)];
    const { actions } = labelActions([pick(2), pick(7)], [face(2, 'Plane', z), face(7, 'Plane', tilt)], [], outline());
    expect(actions.map(a => [a.id, !a.disabled])).toEqual([['distance', false], ['angularity', true], ['parallelism', false], ['perpendicularity', false]]);
    expect(actions[0]!.disabled).toMatch(/2\.000° apart: a distance needs parallel faces/);
    expect(actions[2]!.disabled).toMatch(/2\.000° apart, not parallel/);
  });
  it('refuses edges, generated faces and mixed parts with a reason', () => {
    expect(labelActions([pick(1, { topologyKind: 'Edge' })], [null], [], null).notice).toMatch(/This edge cannot be labeled/);
    expect(labelActions([pick(1, { sourceAddressability: 'RuntimeOnly', selector: null, selectorReason: 'No compiler-owned source topology mapping is available for this display face.' })], [null], [], null).notice)
      .toMatch(/no name a requirement can use: No compiler-owned/);
    expect(labelActions([pick(1), pick(2, { occurrenceId: 'other' })], [null, null], [], null).notice).toMatch(/spans parts/);
  });
  it('refuses a second record of the same kind on the same face', () => {
    const flat = outline(node('p', 'Pmi', null, 'm'), node('a', 'Datum', 'A', 'p', { target: 'part.face("#1")' }),
      node('f', 'Flatness', 'TopFlat', 'p', { target: 'part.face("#2")', tolerance: '0.05mm' }));
    const { actions } = labelActions([pick(2)], [face(2, 'Plane', z)], [datumA], flat);
    expect(actions.find(a => a.id === 'flatness')!.disabled).toBe('TopFlat already sets this flatness; edit it instead.');
    expect(actions.find(a => a.id === 'parallelism')!.disabled).toBeNull();
  });
  it('labels native faces by their construction selectors', () => {
    const side = (n: number) => `face(bracket.Side("profile:section.Outer.Vertex${n}_Vertex${n + 1}"))`;
    const native = (id: number, selector: string) => pick(id, { selector, sourceAddressability: 'DerivedStable', originFeature: 'profile:section.Outer' });
    const plane = (id: number, selector: string, point: number[]) => ({ ...face(id, 'Plane', [1, 0, 0], null, point), selector });
    const { actions, notice } = labelActions([native(4, side(1)), native(6, side(3))], [plane(4, side(1), [30, 0, 0]), plane(6, side(3), [3, 0, 0])], [], null);
    expect(notice).toBeNull();
    const distance = actions.find(a => a.id === 'distance')!;
    expect(distance.disabled).toBeNull();
    expect(distance.measured).toBeCloseTo(27);
    expect(emitDeclarations(distance, { name: 'Reach', nominal: 27, plus: 0.1, minus: 0.1 }))
      .toEqual([`Distance Reach { between: [${side(1)}, ${side(3)}] value: 27mm tolerance: PlusMinus(0.1mm, 0.1mm) }`]);
    const parallel = actions.find(a => a.id === 'parallelism')!;
    expect(parallel.newDatum).toEqual({ selector: side(3), letter: 'A' });
    expect(emitDeclarations(parallel, { name: 'Leg', tolerance: 0.05, datumRefs: ['A'] }))
      .toEqual([`Datum A { target: ${side(3)} }`, `Parallelism Leg { target: ${side(1)} tolerance: 0.05mm datumRefs: [A] }`]);
  });
  it('names a native hole by its construction and never offers to recognize it', () => {
    const wall = { ...face(7, 'Cylinder', [0, 0, 1], 8), selector: 'face(mount.Wall)', axisPoint: [0, 0, 0] };
    const { actions } = labelActions([pick(7, { selector: 'face(mount.Wall)', sourceAddressability: 'DerivedStable' })], [wall], [], null, [], [wall]);
    expect(actions.map(a => a.id)).not.toContain('recognize');
    expect(actions.map(a => a.id)).not.toContain('datum');
    expect(emitDeclarations(actions[0]!, { name: 'MountSize', nominal: 8, plus: 0.1, minus: 0 })).toEqual(['HoleDiameter MountSize { target: mount value: 8mm tolerance: PlusMinus(0.1mm, 0mm) }']);
  });
  it('writes zone forms, material conditions and the other modifiers', () => {
    const { actions } = labelActions([pick(9)], [face(9, 'Cylinder', z, 6)], [datumA], withA);
    const position = actions.find(a => a.id === 'position')!;
    expect(position.zones).toEqual(['Cylindrical', null]);
    expect(emitDeclarations(position, { name: 'P', tolerance: 0.1, datumRefs: ['A'], material: 'LeastMaterial', extraModifiers: ['Statistical'], zone: null }))
      .toEqual(['Position P { target: part.face("#9") tolerance: 0.1mm datumRefs: [A] modifiers: [LeastMaterial, Statistical] }']);
    const profile = actions.find(a => a.id === 'surface-profile')!;
    expect(checkValues(profile, { name: 'Prof', tolerance: 0.2, datumRefs: [] }, withA).errors).toEqual([]);
    expect(emitDeclarations(profile, { name: 'Prof', tolerance: 0.2, datumRefs: [], extraModifiers: ['FreeState'] }))
      .toEqual(['SurfaceProfile Prof { target: part.face("#9") tolerance: 0.2mm modifiers: [FreeState] }']);
    expect(checkValues(profile, { name: 'Prof', tolerance: 0.2, extraModifiers: ['CommonZone'] }, withA).errors).toContain('A common zone joins several features: list them in one requirement.');
  });
  it('offers a note with nothing selected', () => {
    const [note] = labelActions([], [], [], null).actions;
    expect(emitDeclarations(note!, { name: 'Material', text: 'PA12, black' })).toEqual(['Note Material { text: "PA12, black" }']);
  });
});

describe('holes', () => {
  const half = (id: number, axisPoint = [0, 0, 0], d = 6.6) => ({ ...face(id, 'Cylinder', z, d), axisPoint });
  const recognized = (name: string, ...ids: number[]) => node(name, 'Region', name, 'r', { kind: 'HoleShaft', stepFaceEntities: `[${ids.map(i => `"#${i}"`).join(', ')}]` });
  const tree = (...regions: LanguageOutline['nodes']) => outline(node('i', 'InlineStep', 'part', 'm'), node('r', 'Recognize', 'part', 'm'), ...regions,
    node('p', 'Pmi', null, 'm'), node('a', 'Datum', 'A', 'p', { target: 'part.face("#1")' }));
  it('asks to recognize a hole split into halves before labeling it', () => {
    const halves = [half(20), half(21)];
    const { actions, notice } = labelActions([pick(20, { diameterMm: 6.6 })], [halves[0]!], [datumA], withA, [], halves);
    expect(actions.map(a => a.id)).toEqual(['recognize']);
    expect(notice).toMatch(/split this hole/);
    expect(emitDeclarations(actions[0]!, { name: 'Bore' })).toEqual(['Region Bore { kind: HoleShaft stepFaceEntities: ["#20", "#21"] }']);
    expect(labelOperations(tree(), ['Region Bore { kind: HoleShaft stepFaceEntities: ["#20", "#21"] }'], 'part'))
      .toEqual([{ kind: 'insertDeclaration', parent: 'r', source: 'Region Bore { kind: HoleShaft stepFaceEntities: ["#20", "#21"] }' }]);
    expect(labelOperations(withA, ['Region Bore { kind: HoleShaft stepFaceEntities: ["#20"] }'], 'part')[0])
      .toMatchObject({ parent: 'm', source: 'Recognize part {\n    Region Bore { kind: HoleShaft stepFaceEntities: ["#20"] }\n}' });
  });
  it('labels a recognized hole by its name, whichever half is picked', () => {
    const t = tree(recognized('Bore', 20, 21));
    const holes = recognizedHoles(t), halves = [half(20), half(21)];
    const { actions } = labelActions([pick(21)], [halves[1]!], [datumA], t, holes, halves);
    expect(actions.slice(0, 3).map(a => a.id)).toEqual(['diameter', 'position', 'axis-perpendicularity']);
    expect(actions.filter(a => !a.reference).every(a => a.target === 'part.region("Bore")')).toBe(true);
    // Both halves picked are still one hole.
    expect(labelActions([pick(20), pick(21)], halves, [datumA], t, holes, halves).actions[0]!.title).toBe('Diameter Ø6.600');
  });
  it('recognizes several holes at once, then gives them one 4X callout', () => {
    const four = [1, 2, 3, 4].map(i => half(30 + i, [i * 20, 0, 0], 35));
    const fresh = labelActions(four.map((_, i) => pick(31 + i)), four, [datumA], withA, [], four).actions;
    expect(fresh.map(a => a.title)).toEqual(['Recognize 4 holes']);
    expect(emitDeclarations(fresh[0]!, { name: 'Hole' })).toHaveLength(4);
    expect(checkValues(fresh[0]!, { name: 'Hole' }, withA).errors).toEqual([]);
    const t = tree(...[1, 2, 3, 4].map(i => recognized(`Hole${i}`, 30 + i)));
    const { actions } = labelActions(four.map((_, i) => pick(31 + i)), four, [datumA], t, recognizedHoles(t), four);
    expect(actions.map(a => a.title)).toEqual(['4X Ø35.000', '4X Position']);
    expect(emitDeclarations(actions[0]!, { name: 'Bolt', nominal: 35, plus: 0.1, minus: 0 }))
      .toEqual(['HoleDiameter Bolt { target: [Hole1, Hole2, Hole3, Hole4] value: 35mm tolerance: PlusMinus(0.1mm, 0mm) }']);
    const mixed = [...four.slice(0, 3), half(34, [80, 0, 0], 25)];
    expect(labelActions(mixed.map((_, i) => pick(31 + i)), mixed, [datumA], t, recognizedHoles(t), mixed).actions[0]!.disabled).toMatch(/differ in diameter/);
  });
});

describe('label values', () => {
  const hole = labelActions([pick(9, { diameterMm: 6.6002 })], [face(9, 'Cylinder', z, 6.6002)], [datumA], withA).actions;
  it('requires explicit allowances and warns when the model is outside its own band', () => {
    expect(checkValues(hole[0]!, { name: 'Bore', nominal: 6.6 }, withA).errors).toContain('Enter an upper and lower allowance of zero or more.');
    expect(checkValues(hole[0]!, { name: 'Bore', nominal: 6.6, plus: 0.1, minus: 0.1 }, withA)).toEqual({ errors: [], warnings: [] });
    expect(checkValues(hole[0]!, { name: 'Bore', nominal: 6.5, plus: 0.05, minus: 0 }, withA).warnings[0]).toMatch(/does not meet its own requirement/);
    expect(emitDeclarations(hole[0]!, { name: 'Bore', nominal: 6.6, plus: 0.015, minus: 0 })).toEqual(['HoleDiameter Bore { target: part.face("#9") value: 6.6mm tolerance: PlusMinus(0.015mm, 0mm) }']);
  });
  it('accepts only declared, distinct datums and rejects taken names', () => {
    const position = hole[1]!;
    expect(checkValues(position, { name: 'A', tolerance: 0.1, datumRefs: ['A'] }, withA).errors).toContain('The name A is already used.');
    expect(checkValues(position, { name: 'P', tolerance: 0.1, datumRefs: ['A', 'A'] }, withA).errors).toContain('A datum can be referenced once.');
    expect(checkValues(position, { name: 'P', tolerance: 0.1, datumRefs: ['Z'] }, withA).errors).toContain('Z is not a declared datum.');
    expect(emitDeclarations(position, { name: 'P', tolerance: 0.1, datumRefs: ['A'], maximumMaterial: true }))
      .toEqual(['Position P { target: part.face("#9") tolerance: 0.1mm zone: Cylindrical datumRefs: [A] modifiers: [MaximumMaterial] }']);
  });
  it('skips I, O and Q and taken letters', () => {
    expect(nextDatumLetter(outline(...'ABCDEFGH'.split('').map(l => node(l, 'Datum', l, 'm'))))).toBe('J');
  });
  it('reads records and writes into an existing or a new Pmi block', () => {
    expect(pmiRecords(withA)).toEqual([{ nodeId: 'a', kind: 'Datum', name: 'A', target: 'part.face("#1")', fields: { target: 'part.face("#1")' } }]);
    expect(labelOperations(withA, ['Flatness F { target: part.face("#2") tolerance: 0.05mm }'])).toEqual([{ kind: 'insertDeclaration', parent: 'p', source: 'Flatness F { target: part.face("#2") tolerance: 0.05mm }' }]);
    expect(labelOperations(outline(), ['Datum A { target: part.face("#7") }', 'Datum B { target: part.face("#8") }'])[0])
      .toEqual({ kind: 'insertDeclaration', parent: 'm', source: 'Pmi {\n    Datum A { target: part.face("#7") }\n    Datum B { target: part.face("#8") }\n}' });
  });
});

describe('fits and rounding', () => {
  it('rounds export noise away without rounding real sizes', () => {
    expect([24.9973, 6.6, 100.3, 25.4, 24.95].map(defaultGrid)).toEqual([1, 0.1, 0.1, 0.1, 0.01]);
    expect(roundTo(24.9973, 1)).toBe(25);
    expect(roundTo(6.6000001, 0.1)).toBe(6.6);
  });
  it('expands H7 and H8 to allowances by size range', () => {
    expect(fitAllowances('H7', 10)).toEqual({ plus: 0.015, minus: 0 });
    expect(fitAllowances('H7', 10.01)).toEqual({ plus: 0.018, minus: 0 });
    expect(fitAllowances('H8', 6.6)).toEqual({ plus: 0.022, minus: 0 });
    expect(fitAllowances('H7', 600)).toBeNull();
  });
});

describe('reference dimensions', () => {
  const edge = (reference: SelectionDescription['reference']) => pick(30, { topologyKind: 'Edge', faceId: 'edge:30', selector: 'part.edge("#30")', reference });
  const between = edge({ form: 'between', measure: 'distance', valueMm: 80, selectors: ['part.face("#5")', 'part.face("#1")'], reason: null });
  const record = (fields: Record<string, string>) => ({ nodeId: 'w', kind: 'Reference', name: 'Width', target: fields.target ?? null, fields });

  it('labels an edge between two faces by those faces, without a datum or a tolerance', () => {
    const { actions } = labelActions([between], [null], [], outline());
    expect(actions.map(a => a.title)).toEqual(['Reference (80.000)', 'Distance 80.000']);
    expect(checkValues(actions[0]!, { name: 'Width' }, outline()).errors).toEqual([]);
    expect(emitDeclarations(actions[0]!, { name: 'Width' })).toEqual(['Reference Width { between: [part.face("#5"), part.face("#1")] }']);
  });
  it('labels any other edge by the edge, says why, and offers no size', () => {
    const { actions, notice } = labelActions([edge({ form: 'edge', measure: 'radius', valueMm: 5, selectors: ['part.edge("#30")'], reason: 'This arc is not a complete circle.' })], [null], [], outline());
    expect(actions.map(a => a.title)).toEqual(['Reference (R5.000)']);
    expect(notice).toBe('This arc is not a complete circle. It can be shown for reference only.');
    expect(emitDeclarations(actions[0]!, { name: 'Corner' })).toEqual(['Reference Corner { edge: part.edge("#30") }']);
  });
  it('refuses an edge nothing can name, several edges, and the same reference twice', () => {
    expect(labelActions([edge({ form: null, measure: null, valueMm: null, selectors: [], reason: 'No name.' })], [null], [], outline())).toEqual({ actions: [], notice: 'No name.' });
    expect(labelActions([between, between], [null, null], [], outline()).notice).toBe('Select one edge, or faces only.');
    const labeled = outline(node('p', 'Pmi', null, 'm'), node('w', 'Reference', 'Width', 'p', { between: '[part.face("#1"), part.face("#5")]' }));
    expect(labelActions([between], [null], [], labeled).actions[0]!.disabled).toBe('Width already shows this size.');
  });
  it('becomes a distance from the datum once one of its faces is one, keeping its name', () => {
    const written = record({ between: '[part.face("#5"), part.face("#1")]' });
    expect(promotion(written, 80, [], []).datum).toBeNull();
    const { action, datum } = promotion(written, 80, [], [datumA]);
    expect(datum).toBe('A');
    const tree = outline(node('p', 'Pmi', null, 'm'), node('w', 'Reference', 'Width', 'p'));
    const values = { name: 'Width', nominal: 80, plus: 0.1, minus: 0.1 };
    expect(checkValues(action!, { ...values, plus: undefined }, tree).errors).toEqual(['Enter an upper and lower allowance of zero or more.']);
    expect(checkValues(action!, values, tree).errors).toEqual([]);
    expect(actionOperations(tree, action!, values)).toEqual([{ kind: 'removeDeclaration', node: 'w' },
      { kind: 'insertDeclaration', parent: 'p', source: 'Distance Width { between: [part.face("#1"), part.face("#5")] value: 80mm tolerance: PlusMinus(0.1mm, 0.1mm) }' }]);
  });
  it('becomes a hole size on a native or recognized hole, and says when it cannot', () => {
    expect(promotion(record({ target: 'face(mount.Wall)' }), 8, [], []).action!.target).toBe('mount');
    const split = record({ target: '[part.face("#20"), part.face("#21")]' });
    expect(promotion(split, 8, [], []).reason).toMatch(/choose Recognize first/);
    expect(promotion(split, 8, [{ name: 'Bore', body: 'part', nodeId: 'r', entities: ['#20', '#21'] }], []).action!.target).toBe('part.region("Bore")');
    expect(promotion(record({ target: 'face(hub.Side("x"))' }), 8, [], []).reason).toMatch(/Only a hole/);
    expect(promotion(record({ edge: 'part.edge("#30")' }), 5, [], []).reason).toMatch(/Edges cannot be held to a size/);
  });
});
