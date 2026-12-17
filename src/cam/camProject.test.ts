import { describe, expect, it } from 'vitest';
import { presets } from './presets';
import { defaultsFor, packageZip, project, type Result } from './camProject';

const defaults = defaultsFor(presets[0]);
const root = presets[0].root;
it('links the edited block and its own stock and fixture to the shop', () => {
  const preset = presets[1];
  const files = project('edited model', { ...defaultsFor(preset), top: '21', passOrder: 'group' }, preset);
  expect(files['03-machined-block.firmament']).toBe('edited model');
  expect(files[preset.root]).toContain('Firmament("03-machined-block").MachinedBlock');
  expect(files[preset.root]).toContain('top: 21mm');
  expect(files[preset.root]).toContain('width: 66mm');
  expect(files[preset.root]).not.toContain('BearingMount');
});
describe('Bearing mount CAM preset', () => {
  it('schedules independently of the island tool choice', () => {
    expect(project('', defaults)[root]).not.toMatch(/^\s*passOrder:/m);
    const scheduled = project('', { ...defaults, passOrder: 'group' })[root];
    expect(scheduled).toMatch(/^\s*passOrder: "MinimizeToolChanges"/m);
    expect(scheduled).not.toMatch(/^\s*islandRoughingOptions:/m);
    expect(() => project('', { ...defaults, passOrder: 'unknown' })).toThrow(/setup/);
  });
  it('keeps alternative island passes opt-in and locked in the job source', () => {
    const source = project('', defaults)[root];
    expect(source).not.toMatch(/^\s*islandRoughingOptions:/m);
    const options = project('', { ...defaults, strategy: 'compare' })[root];
    expect(options).toMatch(/^\s*islandRoughingOptions: \[WideRough\]/m);
    expect(options).toMatch(/^\s*islandFloorOptions: \[WideFloor\]/m);
  });
  it('packages the active source and applies only the requested overrides', () => {
    const source = 'Model BearingMount { /* local edit */ }';
    const files = project(source, { ...defaults, width: '142.25', maxFeed: '900', slots: '10', coolant: 'Off' });
    expect(files['showcase-bearing-mount.firmament']).toBe(source);
    expect(files[root]).toContain('Firmament("showcase-bearing-mount").BearingMount');
    expect(files[root]).toContain('width: 142.25mm');
    expect(files[root]).toContain('width: 120mm');
    expect(files['shop.firmament']).toContain('maxFeedMmPerMin: 900.0');
    expect(files['shop.firmament']).toContain('maxSlot: 10\n    coolant: "Off"');
    expect(project(source, defaults)[root]).toContain('width: 140mm');
  });
  it('rejects invalid parameters before generating Firmament', () => {
    for (const bad of [{ slots: '1.2' }, { width: '0' }, { maxFeed: '1e999' }, { coolant: 'Unknown' }])
      expect(() => project('', { ...defaults, ...bad })).toThrow(/setup/);
  });
  it('blocks an unverified program even if the bytes are present', () => {
    expect(() => packageZip({ job: { canPost: false }, build: { program: '123', receipt: '{}' } } as Result)).toThrow(/Recheck/);
  });
});
