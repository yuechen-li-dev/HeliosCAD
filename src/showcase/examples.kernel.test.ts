import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import examples from './examples.json';
import { kernel, kernelRuntime } from '../test/kernel';

/** Examples whose build takes the interpreted development runtime over ten seconds: checked on the AOT runtime, or
 * when HELIOS_KERNEL_SLOW is set, as CI does. */
const slow = new Set(['bolt', 'guitar', 'perforated-cup', 'spur-gear', 'atlas']);
const runSlow = kernelRuntime === 'aot' || !!process.env.HELIOS_KERNEL_SLOW;

/** Every gallery example compiles with no errors, from the same intact documents the gallery opens. */
describe('gallery examples', () => {
  for (const example of examples) it.skipIf(slow.has(example.id) && !runSlow)(`${example.title} compiles`, async () => {
    const folder = join('fixtures/showcase', example.id);
    const documents = Object.fromEntries(readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter(name => /\.(firmament|firmasm)$/.test(name)).map(name => [name.replaceAll('\\', '/'), readFileSync(join(folder, name), 'utf8')]));
    const cad = await kernel();
    const { model, diagnostics } = await cad.compile(documents[example.root]!, { sourceName: example.root, projectDocuments: documents });
    expect(diagnostics.filter(d => d.severity === 'error').map(d => `${d.code}: ${d.message}`)).toEqual([]);
    expect(model?.mesh.definitions.length).toBeGreaterThan(0);
  }, 240_000);
});
