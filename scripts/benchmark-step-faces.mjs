// Local diagnostic. Compare the same imported packet on warm, independent WASM workers.
import { chromium } from 'playwright';
import { serveSdk } from './benchmark-server.mjs';
import { resolve } from 'node:path';

const [file, root, rounds = '2'] = process.argv.slice(2);
if (!file || !Number.isSafeInteger(+root) || !(+rounds >= 1))
  throw Error('Expected assembly.step, solid entity number and optional rounds');
const server = await serveSdk(process.env.HELIOS_STEP_DEV === '1' ? 'runtime' : 'runtime-aot', resolve(file));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 300));
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.evaluate(
    async ({ root, rounds }) => {
      const { Aetheris } = await import('/index.js');
      const workers = await Promise.all(Array.from({ length: 3 }, () => Aetheris.create({ worker: true })));
      const [owner] = workers;
      try {
        const index = await owner.inspectStep(await (await fetch('/packet.ndjson')).blob());
        const part = index.parts.find((p) => p.root === root);
        if (!part) throw Error('Unknown STEP entity ' + root);
        const packet = await owner.stepInspectionPacket(index.sessionId, part.id);
        await owner.closeStepInspection(index.sessionId);
        const hex = async (bytes) =>
          Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
            n.toString(16).padStart(2, '0')
          ).join('');
        let reference;
        // Trace only this diagnostic. The join also includes packing and transfer to the page.
        let trace;
        for (const cad of workers) {
          const request = cad.transport.request.bind(cad.transport);
          cad.transport.request = async (message) => {
            if (message.operation !== 'stepFaceExchange') return request(message);
            const start = performance.now();
            const value = await request(message);
            trace[message.action + message.index] = Math.round(performance.now() - start);
            return value;
          };
        }
        window.samples = [];
        for (let round = 0; round < rounds; round++)
          for (const n of round % 2 ? [3, 2, 1] : [1, 2, 3]) {
            let report, imported, returned;
            trace = {};
            const start = performance.now();
            const mesh = await owner.inspectStepPacket(packet, () => {
              imported = performance.now();
              if (n > 1)
                return {
                  peers: workers.slice(1, n),
                  release: (r) => {
                    report = r;
                    returned = performance.now();
                  }
                };
            });
            const end = performance.now();
            if (n > 1 && (!report || report.error || !report.bytes))
              throw Error('Peer failed ' + JSON.stringify(report));
            const digest = (
              await Promise.all(
                [
                  mesh.positions,
                  mesh.normals,
                  mesh.indices,
                  new TextEncoder().encode(JSON.stringify([mesh.ranges, mesh.edges]))
                ].map(hex)
              )
            ).join('/');
            reference ??= digest;
            if (reference !== digest)
              throw Error('STEP face batch geometry differed on ' + part.name + ' at ' + n + ' lanes');
            window.samples.push({
              part: part.name,
              round,
              lanes: n,
              importMs: Math.round(imported - start),
              meshMs: Math.round(end - imported),
              joinMs: returned ? Math.round(end - returned) : undefined,
              trace,
              bytes: report?.bytes ?? 0,
              triangles: mesh.indices.length / 3,
              missing: mesh.ranges.filter((r) => !r.triangleCount).length,
              digest: digest.slice(0, 16)
            });
          }
      } finally {
        for (const cad of workers) cad.terminate();
      }
    },
    { root: +root, rounds: +rounds }
  );
  for (const record of await page.evaluate(() => window.samples)) console.log(JSON.stringify(record));
} finally {
  await browser?.close();
  server.close();
}
