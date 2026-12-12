import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const fixture = new URL('../fixtures/production-usage/door-draft.firmament', import.meta.url);
const trace = [
  { reference: 'line3', from: 'arc1End', to: 'line1Start', connect: true },
  { reference: 'arc1', from: 'line2End', to: 'arc1End', connect: true },
  { reference: 'line2', from: 'line1End', to: 'line2End', connect: true },
  { reference: 'line1', from: 'line1Start', to: 'line1End', connect: true },
];

// Reuse the authenticated browser and its HTTP cache. Isolate probe messages
// from the editor, using the worker URL the extracted app actually loaded.
export async function qualifyCurvedDrafts(page, count) {
  let workerUrl;
  for (const worker of page.workers()) {
    if (await worker.evaluate(() => self.name).catch(() => '') === 'Aetheris CAD') {
      workerUrl = worker.url();
      break;
    }
  }
  assert.ok(workerUrl, 'No running Aetheris CAD worker in the packaged editor');
  const source = await readFile(fixture, 'utf8');
  const timings = await page.evaluate(async ({ workerUrl, source, trace, count }) => {
    const start = performance.now();
    const worker = new Worker(workerUrl, { type: 'module' });
    let sequence = 0;
    const request = value => new Promise((resolve, reject) => {
      const id = ++sequence;
      const phase = value.operation === 'info' ? 'runtime startup' : `${value.operation} revision ${value.sourceRevision}`;
      const limit = value.operation === 'info' ? 120_000 : 20_000;
      const fail = message => reject(new Error(`AOT curved draft ${phase}: ${message}`));
      const timer = setTimeout(() => fail(`timed out after ${limit} ms`), limit);
      worker.onerror = event => { clearTimeout(timer); fail(event.message || 'worker failed'); };
      worker.onmessage = event => {
        if (event.data.id !== id) return;
        clearTimeout(timer);
        if (event.data.error) fail(event.data.error.message);
        else resolve(event.data.result);
      };
      worker.postMessage({ version: 1, id, request: value, runtimeBase: new URL('/aetheris-runtime-aot/', location.href).href });
    });
    try {
      await request({ operation: 'info' });
      const ready = performance.now();
      // Clockwise triggers the winding retry that used to abort on the first
      // edit. Alternate with the direct order, then repeat on fresh revisions.
      for (let i = 0; i < count; i++) {
        const current = { source: source + `\n// fresh draft ${i}\n`, sourceName: 'intellidraft.firmament', sourceRevision: String(i) };
        await request({ ...current, operation: 'languageSketch' });
        const result = await request({ ...current, operation: 'languageSketchEdit', sketchEdit: {
          kind: 'construction', construction: { action: 'trace', parent: 'DraftPart/layout', name: 'section', trace: i % 2 === 0 ? trace : trace.toReversed() },
        } });
        if (result.document !== current.sourceName || result.revision !== current.sourceRevision)
          throw new Error(`Trace ${i} lost its document or revision during winding correction`);
        if (!result.changed || !result.text.includes('Profile section') || !result.text.includes(`// fresh draft ${i}\n`))
          throw new Error(`Trace ${i} did not produce a profile in the current draft`);
      }
      return { startupMs: Math.round(ready - start), editsMs: Math.round(performance.now() - ready) };
    } finally { worker.terminate(); }
  }, { workerUrl, source, trace, count });
  console.log(`AOT curved drafts: startup ${timings.startupMs} ms, ${count} traces in ${timings.editsMs} ms.`);
}
