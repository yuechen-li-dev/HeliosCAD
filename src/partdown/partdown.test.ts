import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addFiles, analyze, buildState, complete, declaration, lookup, outline, partProject, setParam, sourceSha256 } from './partdown';

const pedestal = readFileSync('src/partdown/pedestal.part', 'utf8');
const codes = (source: string) => analyze(source, 'pedestal.part').map(d => d.code);
const names = (source: string) => sourceSha256(source).then(sourceSha256 => JSON.stringify({ schema: 'aetheris/step-face-names/v1', sourceSha256, parameters: { bore_d: { value: 30, unit: 'mm' }, holes: { value: 4, unit: '' } }, faces: { 'bore.wall': [526] } }));

describe('Partdown source', () => {
  it('reads parameters with their ranges and labels', () => {
    expect(outline(pedestal).title).toBe('Bearing pedestal');
    expect(outline(pedestal).params.find(p => p.name === 'bore_d')).toMatchObject({ kind: 'length', value: 30, min: 20, max: 36, label: 'Bearing bore' });
    expect(outline(pedestal).params).toHaveLength(8);
  });
  it('finds nothing wrong with a good part, including a hand-edited one', () => {
    expect(analyze(pedestal, 'pedestal.part')).toEqual([]);
    expect(codes(pedestal.replace(/\}\s*$/, '  sketch cut_sketch_1 on base.top {\n    shape_1 = rect(13.5, 7.5, center: [41.75, -8.75])\n  }\n  cut_1 = cut(cut_sketch_1, depth: 1)\n  push_1 = offset(cut_1.top, by: 1)\n  low = bolts[2].wall.near([1, 2, 3])\n  //off old = fillet(gone.top, 3)\n  check size.z < 90\n}\n'))).toEqual([]);
    expect(codes(pedestal.replaceAll('\n', '\r\n'))).toEqual([]);
  });
  it.each([
    ['partdown-range', 'bore_d: length = 30 in', 'bore_d: length = 40 in', '40'],
    ['partdown-unknown-face', 'size(bore.wall', 'size(bore.walls', 'walls'],
    ['partdown-unknown-name', 'position(bore.wall', 'position(boar.wall', 'boar'],
    ['partdown-duplicate', '  rim = chamfer', '  foot = chamfer', 'foot'],
    ['partdown-header', 'partdown 2', 'partdown 1', 'partdown 1'],
    ['partdown-bracket', 'extrude(base_plan, thick)', 'extrude(base_plan, thick', '('],
  ])('reports %s where it is', (code, before, after, at) => {
    expect(pedestal).toContain(before);
    const source = pedestal.replace(before, after), found = analyze(source, 'pedestal.part')[0];
    expect(found.code).toBe(code);
    expect(source.slice(found.source!.start, found.source!.start + found.source!.length)).toBe(at);
  });
  describe('version 3', () => {
    const migrated = readFileSync('src/partdown/pedestal-v3.part', 'utf8'); // ShapeKit's own migration of the pedestal
    const param = (line: string) => outline(`partdown 3\npart "A" {\n  param ${line}\n}\n`).params[0];
    it('reads the migrated part like the original', () => {
      expect(analyze(migrated, 'pedestal.part')).toEqual([]);
      const plain = (source: string) => outline(source).params.map(({ name, kind, value, base, min, max, label }) => ({ name, kind, value, base, min, max, label }));
      expect(plain(migrated)).toEqual(plain(pedestal));
      expect(setParam(migrated, 'bore_d', 25.4)).toBe(migrated.replace('bore_d: length = 30 mm', 'bore_d: length = 25.4 mm'));
      expect(lookup(migrated, migrated.indexOf('d: bore_d') + 5)!.detail).toBe('length = 30 mm in 20..36 mm · Bearing bore');
    });
    it('keeps to the unit the part is written in', () => {
      expect(param('a = 3/4 inch in 12..30 mm "In"')).toMatchObject({ kind: 'length', text: '3/4', unit: 'inch', value: .75, base: 19.05, min: 0.472440944882, label: 'In' });
      expect(param('a = 1 1/8 inch')).toMatchObject({ value: 1.125, base: 28.575, min: null });
      expect(param('a = 1 in in 0.5..2 in')).toMatchObject({ unit: 'in', value: 1, min: .5, max: 2 });
      expect(param('a = 15 deg in 0..30 deg')).toMatchObject({ kind: 'angle', value: 15, max: 30 });
      expect(param('holes: count = 4 in 2..8')).toMatchObject({ kind: 'count', unit: '', value: 4, max: 8 });
      expect(param('a = 2 * b in 1..3 mm')).toMatchObject({ text: '2 * b', value: null, max: null });
      expect(param('a = 5 W')).toMatchObject({ unit: 'W', value: 5 });
    });
  });
  it('reports a name used above its own line', () =>
    expect(codes(pedestal.replace('  base = extrude(base_plan, thick)', '  early = chamfer(edges(boss.top), 1)\n  base = extrude(base_plan, thick)'))).toEqual(['partdown-order']));
  it('completes the faces of a feature, and names defined above', () => {
    const at = (text: string) => pedestal.indexOf(text) + text.length;
    expect(complete(pedestal, at('size(bore.')).map(s => s.label)).toContain('counterbore_wall');
    const above = complete(pedestal, at('  boss = extrude(')).map(s => s.label);
    expect(above).toContain('boss_plan'); expect(above).not.toContain('bore');
    expect(complete(pedestal, at('// Carries the'))).toEqual([]);
  });
  it('explains a parameter under the cursor', () =>
    expect(lookup(pedestal, pedestal.indexOf('d: bore_d') + 5)).toMatchObject({ name: 'bore_d', detail: 'length = 30 in 20..36 · Bearing bore' }));
  it('sets a parameter in place and keeps to its range', () => {
    expect(setParam(pedestal, 'bore_d', 25.4)).toBe(pedestal.replace('bore_d: length = 30 in', 'bore_d: length = 25.4 in'));
    expect(setParam(pedestal, 'bore_d', 40)).toBeNull();
    expect(setParam(pedestal, 'missing', 1)).toBeNull();
  });
});

describe('Partdown builds', () => {
  it('knows whether the exported files belong to the source', async () => {
    const documents = { 'parts/pedestal.part': pedestal, 'parts/pedestal.step': 'ISO', 'parts/pedestal.faces.json': await names(pedestal) };
    expect((await buildState('parts/pedestal.part', documents)).state).toBe('current');
    expect((await buildState('parts/pedestal.part', { ...documents, 'parts/pedestal.part': pedestal.replaceAll('\n', '\r\n') })).state).toBe('current');
    expect((await buildState('parts/pedestal.part', { ...documents, 'parts/pedestal.part': setParam(pedestal, 'bore_d', 32)! })).state).toBe('changed');
    expect((await buildState('parts/pedestal.part', { 'parts/pedestal.part': pedestal })).state).toBe('unbuilt');
  });
  it('keeps the sizes of a family beside its source and knows when they are out of date', async () => {
    const drive = { 'drive.firmasm': 'Assembly D {}', 'parts/pedestal.part': pedestal };
    const next = addFiles('drive.firmasm', drive, { 'bore_d=24,boss_d=38.step': 'ISO', 'bore_d=24,boss_d=38.faces.json': await names(pedestal) });
    expect(next.added).toEqual(['parts/pedestal.variants/bore_d=24,boss_d=38.step', 'parts/pedestal.variants/bore_d=24,boss_d=38.faces.json']);
    expect(next.declared).toEqual([]);
    expect(await buildState('parts/pedestal.part', next.documents)).toMatchObject({ state: 'current', family: true });
    expect(await buildState('parts/pedestal.part', { ...next.documents, 'parts/pedestal.part': pedestal + ' ' })).toMatchObject({ state: 'changed', family: true });
    expect(() => addFiles('drive.firmasm', { ...drive, 'other.part': '' }, { 'bore_d=24.step': '' })).toThrow('which part');
  });
  it('declares a part with the values it was built with', async () => {
    const documents = { 'parts/bearing-pedestal.faces.json': await names(pedestal) };
    expect(declaration('parts/bearing-pedestal.step', documents)).toEqual({ name: 'Bearing_pedestal', text: 'Declare Bearing_pedestal {\n    from: Step("parts/bearing-pedestal")\n    Param bore_d: Length = 30mm\n}\n' });
    expect(partProject('pedestal.step', {}).root).toBe('pedestal.firmasm');
  });
  it('adds a part beside the root, declares it once, and puts a rebuilt one back where it was', () => {
    const root = 'work/drive.firmasm', drive = { [root]: 'Assembly Drive {}\n' };
    const first = addFiles(root, drive, { 'pedestal.part': 'a', 'pedestal.step': 'b', 'pedestal.faces.json': '{}' });
    expect(first.added).toEqual(['work/pedestal.part', 'work/pedestal.step', 'work/pedestal.faces.json']);
    expect(first.documents[root]).toBe('Assembly Drive {}\n\nDeclare Pedestal {\n    from: Step("pedestal")\n}\n');
    const nested = { ...drive, [root]: 'Declare P { from: Step("parts/pedestal") }', 'work/parts/pedestal.part': 'a', 'work/parts/pedestal.step': 'b' };
    const again = addFiles(root, nested, { 'pedestal.step': 'c', 'pedestal.faces.json': '{}' });
    expect(again).toMatchObject({ replaced: ['work/parts/pedestal.step'], added: ['work/parts/pedestal.faces.json'], declared: [] });
    expect(addFiles(root, { [root]: 'Declare Pedestal {}' }, { 'pedestal.step': '' }).declared).toEqual(['Pedestal2']);
    expect(() => addFiles('a.firmasm', { 'a.firmasm': '', 'x/p.step': '', 'y/p.step': '' }, { 'p.step': '' })).toThrow('several files');
    expect(addFiles('a.firmament', { 'a.firmament': 'x' }, { 'p.step': '' }).documents['a.firmament']).toBe('x');
  });
});
