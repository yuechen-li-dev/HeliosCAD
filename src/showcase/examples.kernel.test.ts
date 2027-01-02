import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import examples from './examples.json';
import { kernel, kernelRuntime } from '../test/kernel';

/** Heavy examples run on the production AOT runtime and on explicit slow runs.
 * The interpreted SDK can exceed its per-definition display budget on the planetary ring and the power header housing. */
const slow = new Set(['bolt', 'guitar', 'perforated-cup', 'spur-gear', 'atlas', 'planetary', 'power-header']);
const runSlow = kernelRuntime === 'aot' || !!process.env.HELIOS_KERNEL_SLOW;

/** Every gallery example compiles with no errors, from the same intact documents the gallery opens. */
describe('gallery examples', () => {
  for (const example of examples) it.skipIf(slow.has(example.id) && !runSlow)(`${example.title} compiles`, async () => {
    const folder = join('fixtures/showcase', example.id);
    const documents = Object.fromEntries(readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter(name => /\.(firmament|firmasm)$/.test(name)).map(name => [name.replaceAll('\\', '/'), readFileSync(join(folder, name), 'utf8')]));
    const cad = await kernel();
    const { model, diagnostics } = await cad.compile(documents[example.root]!, { sourceName: example.root, projectDocuments: documents })
      .catch((error: unknown) => {
        if (error instanceof Error && 'details' in error && error.details)
          throw new Error(`${example.root}: ${error.message} ${String(error.details)}`, { cause: error });
        throw error;
      });
    expect(diagnostics.filter(d => d.severity === 'error').map(d => `${d.code}: ${d.message}`)).toEqual([]);
    expect(model?.mesh.definitions.length).toBeGreaterThan(0);
    if (example.id === 'supported-bridge') {
      const plan = model!.mesh.removalPlan!;
      expect(plan.status).toBe('Complete');
      expect(plan.steps.map(s => s.path)).toEqual(['Stand.Bridge', 'Stand.Left', 'Stand.Right']);
      expect(plan.support?.gravity).toBe('-Z');
      expect(plan.support?.states).toHaveLength(3);
      expect(plan.orderChanges?.[0].reason).toContain('Tipping risk');
    }
    if (example.id === 'planetary') {
      const solids = model!.mesh.occurrences.filter(o => o.definitionId);
      expect(solids).toHaveLength(9);
      const plan = model!.mesh.removalPlan!;
      expect(plan.status).toBe('Complete');
      expect(plan.base).toBe('Planetary.Spider');
      expect(plan.steps).toHaveLength(8);
      for (const station of ['East', 'NorthWest', 'SouthWest']) {
        const pin = 'Planetary.' + station + '.Pin', wheel = 'Planetary.' + station + '.Wheel';
        const paths = plan.steps.map(s => s.path);
        expect(paths.indexOf(pin)).toBeGreaterThanOrEqual(0);
        expect(paths.indexOf(pin)).toBeLessThan(paths.indexOf(wheel));
        expect(plan.steps[paths.indexOf(pin)].direction).toBe('+Z');
        expect(plan.blocks).toContainEqual({ part: pin, direction: '-Z', obstacle: wheel });
      }
      expect(model!.motions.map(c => c.name)).toEqual(['SevenTurns', 'Continuous']);
      const end = await model!.sampleMotion('SevenTurns', 7);
      expect(end.state['Reduction.Sun']).toBe(2520);
      expect(end.state['Reduction.Carrier']).toBe(720);
      const quarter = await model!.sampleMotion('SevenTurns', 0.875);
      const matrix = (part: string) => quarter.transforms.find(t =>
        t.id === solids.find(o => o.path === 'Planetary.' + part)!.id)!.matrix;
      expect(matrix('Core.Ring')[0]).toBeCloseTo(1, 10);
      expect(matrix('Spider')[1]).toBeCloseTo(1, 10);
      expect(matrix('East.Wheel')[1]).toBeCloseTo(0.5, 10);
      const loop = await model!.sampleMotion('Continuous', 21, { preserveEndpoint: true });
      expect(loop.state['Reduction.Carrier']).toBe(2160);
      for (const station of ['East', 'NorthWest', 'SouthWest']) {
        const at = (part: string) => solids.find(o => o.path === `Planetary.${station}.${part}`)!.transform.slice(12, 15);
        const [x, y, z] = at('Wheel');
        expect(Math.hypot(x, y)).toBeCloseTo(42, 5);
        expect(z).toBe(0);
        expect(at('Pin')).toEqual([x, y, -6.25]);
        for (const part of ['Pin', 'Wheel']) {
          const moved = matrix(station + '.' + part);
          expect(moved[12]).toBeCloseTo(-y, 7);
          expect(moved[13]).toBeCloseTo(x, 7);
        }
      }
      const blocked = documents[example.root]!.replace('base: Spider',
        'base: Spider\n    Remove WrongWay { part: East.Pin; direction: -Z }');
      const refusal = await cad.compile(blocked, { sourceName: example.root,
        projectDocuments: { ...documents, [example.root]: blocked } });
      expect(refusal.diagnostics.some(d => d.severity === 'error' &&
        /East\.Pin.*-Z.*East\.Wheel.*\+Z/.test(d.message))).toBe(true);
    }
  }, 240_000);
});
