import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import examples from './examples.json';
import { kernel, kernelRuntime } from '../test/kernel';

/** Heavy examples run on the production AOT runtime and on explicit slow runs.
 * The interpreted SDK can exceed its per-definition display budget on the planetary ring. */
const slow = new Set(['bolt', 'guitar', 'perforated-cup', 'spur-gear', 'atlas', 'planetary']);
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
    if (example.id === 'planetary') {
      const solids = model!.mesh.occurrences.filter(o => o.definitionId);
      expect(solids).toHaveLength(9);
      for (const station of ['East', 'NorthWest', 'SouthWest']) {
        const at = (part: string) => solids.find(o => o.path === `Planetary.${station}.${part}`)!.transform.slice(12, 15);
        const [x, y, z] = at('Wheel');
        expect(Math.hypot(x, y)).toBeCloseTo(42, 5);
        expect(z).toBe(0);
        expect(at('Pin')).toEqual([x, y, -6.25]);
      }
    }
  }, 240_000);
});
