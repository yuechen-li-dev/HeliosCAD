import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { createServer } from 'node:http';

const docs = Object.fromEntries(
  ['carrier.firmament', 'stage.firmasm'].map((name) => [
    name,
    readFileSync(resolve('fixtures/showcase/planetary', name), 'utf8')
  ])
);
// Serve the installed SDK exactly as built. No source or user files leave localhost.
const root = resolve('node_modules/@aetheris/cad/dist');
const runtimeDir = process.argv.includes('--aot') ? 'runtime-aot' : 'runtime';
const iterations = Number(process.argv[2] === '--aot' ? 3 : (process.argv[2] ?? 3));
if (!Number.isInteger(iterations) || iterations < 1) throw Error('Expected a positive repetition count');
readFileSync(resolve(root, runtimeDir, '_framework/dotnet.js'));
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/') {
    res.setHeader('Content-Type', 'text/html');
    return res.end('<title>Planetary benchmark</title>');
  }
  if (path === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }
  const runtime = path.startsWith('/runtime/');
  const base = resolve(root, runtime ? runtimeDir : '.');
  const file = resolve(base, path.slice(runtime ? 9 : 1));
  if (!file.startsWith(base + sep)) {
    res.writeHead(404);
    return res.end();
  }
  try {
    const data = readFileSync(file);
    res.setHeader(
      'Content-Type',
      file.endsWith('.js')
        ? 'text/javascript'
        : file.endsWith('.wasm')
          ? 'application/wasm'
          : 'application/octet-stream'
    );
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  const page = await browser.newPage();
  page.on('console', (m) => console.log(m.text().slice(0, 500)));
  await page.goto('http://127.0.0.1:' + server.address().port);
  console.log(JSON.stringify({ runtimeDir, iterations, browser: browser.version() }));
  await page.evaluate(
    async ({ docs, iterations }) => {
      const modes = ['kernel', 'cpu', 'webgpu'];
      const { Aetheris } = await import('/index.js');
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      console.log(
        JSON.stringify({
          vendor: adapter?.info.vendor,
          architecture: adapter?.info.architecture,
          software: adapter?.info.isFallbackAdapter
        })
      );
      const sessions = {};
      for (const mode of modes)
        sessions[mode] = await Aetheris.create({
          worker: true,
          wasmUrl: '/runtime/',
          tessellation: mode === 'kernel' ? undefined : mode
        });
      const rows = [];
      // Each worker pays one cold build. Rotate the order on subsequent fresh model sessions.
      for (let i = 0; i <= iterations; i++)
        for (const mode of [...modes.slice(i % 3), ...modes.slice(0, i % 3)]) {
          const start = performance.now();
          const { model, diagnostics } = await sessions[mode].compile(docs['stage.firmasm'], {
            sourceName: 'stage.firmasm',
            projectDocuments: docs
          });
          const ms = performance.now() - start;
          if (!model) throw Error(JSON.stringify(diagnostics));
          const t = model.timings;
          const row = {
            mode,
            i,
            total: ms,
            mesh: t.meshMilliseconds + (t.prism?.totalMilliseconds ?? 0),
            ...t.prism
          };
          console.log(JSON.stringify(row));
          rows.push(row);
          if (mode !== 'kernel' && t.prism?.definitions !== 3) throw Error('Missing planned wheels');
          if (
            mode === 'webgpu' &&
            adapter &&
            !adapter.info.isFallbackAdapter &&
            t.prism?.backend !== 'webgpu'
          )
            throw Error(t.prism?.fallback || 'GPU inactive');
          if (model.mesh.occurrences.filter((o) => o.definitionId).length !== 9)
            throw Error('Missing instances');
          if (i === 0)
            for (const d of model.mesh.definitions) {
              const p = d.positions,
                n = d.normals,
                ids = d.indices;
              const key = (j) => [0, 1, 2].map((k) => Math.fround(p[j * 3 + k])).join(',');
              const edges = new Set();
              let volume = 0;
              for (let j = 0; j < ids.length; j += 3) {
                const a = ids[j],
                  b = ids[j + 1],
                  c = ids[j + 2];
                const v = (id) => [0, 1, 2].map((k) => Math.fround(p[id * 3 + k]));
                const pa = v(a),
                  u = v(b).map((x, k) => x - pa[k]),
                  w = v(c).map((x, k) => x - pa[k]);
                const cross = [
                  u[1] * w[2] - w[1] * u[2],
                  u[2] * w[0] - u[0] * w[2],
                  u[0] * w[1] - u[1] * w[0]
                ];
                const dot = cross.reduce(
                  (sum, x, k) => sum + x * (n[3 * a + k] + n[3 * b + k] + n[3 * c + k]),
                  0
                );
                if (!(dot > 0)) throw Error('Degenerate or reversed ' + d.identity + ' ' + j);
                volume += cross.reduce((sum, x, k) => sum + x * pa[k], 0);
                for (const [x, y] of [
                  [a, b],
                  [b, c],
                  [c, a]
                ]) {
                  const id = key(x) + '|' + key(y);
                  if (edges.has(id)) throw Error('Nonmanifold ' + d.identity);
                  edges.add(id);
                }
              }
              if (!(volume > 0)) throw Error('Negative volume ' + d.identity);
              for (const e of edges)
                if (!edges.has(e.split('|').reverse().join('|'))) throw Error('Open ' + d.identity + ' ' + e);
            }
          await model.dispose();
        }
      for (const mode of modes) {
        const median = (k) => {
          const a = rows
            .filter((r) => r.mode === mode && r.i)
            .map((r) => r[k])
            .sort((x, y) => x - y);
          return a[Math.floor(a.length / 2)];
        };
        console.log(
          JSON.stringify({
            mode,
            medianTotal: median('total'),
            medianMesh: median('mesh'),
            medianExpansion: median('totalMilliseconds')
          })
        );
        await sessions[mode].dispose();
      }
    },
    { docs, iterations }
  );
} finally {
  await browser?.close();
  server.close();
}
