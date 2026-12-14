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
const profile = process.argv.includes('--profile');
const telos = process.argv.includes('--telos');
const edits = process.argv.includes('--edits');
const runtimeDir = process.argv.includes('--aot') ? 'runtime-aot' : 'runtime';
const iterations = Number(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 3);
if (!Number.isInteger(iterations) || iterations < 1) throw Error('Expected a positive repetition count');
readFileSync(resolve(root, runtimeDir, '_framework/dotnet.js'));
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/') {
    res.setHeader('Content-Type', 'text/html');
    return res.end(
      '<title>Planetary benchmark</title><script type="importmap">{"imports":{"three":"/three/three.module.js"}}</script>'
    );
  }
  if (path === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }
  const runtime = path.startsWith('/runtime/');
  const dependency = path.startsWith('/telos/') ? '/telos/' : path.startsWith('/three/') ? '/three/' : null;
  const base = dependency
    ? resolve(
        dependency === '/telos/' ? 'node_modules/@aetheris/three-telos/dist' : 'node_modules/three/build'
      )
    : resolve(root, runtime ? runtimeDir : '.');
  const file = resolve(base, path.slice(dependency?.length ?? (runtime ? 9 : 1)));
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
  page.on('console', (m) => console.log(m.text()));
  await page.goto('http://127.0.0.1:' + server.address().port);
  console.log(JSON.stringify({ runtimeDir, iterations, browser: browser.version() }));
  await page.evaluate(
    async ({ docs, iterations, telos, profile, edits }) => {
      const modes = telos ? ['cpu', 'webgpu', 'resident'] : ['kernel', 'cpu', 'webgpu'];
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
      let host, fromDisplayMesh, referencePick, referenceGrid;
      const errors = [];
      if (telos) {
        const api = await import('/telos/index.js');
        fromDisplayMesh = api.fromDisplayMesh;
        const canvas = document.body.appendChild(document.createElement('canvas'));
        host = await api.TelosHost.create(canvas, (message) => errors.push(message), undefined, {
          residentPrisms: true
        });
        host.resize(960, 640);
        console.log(
          'Telos adapter',
          JSON.stringify([host.owner.adapter.info.vendor, host.owner.adapter.info.architecture])
        );
      }

      // Only the untimed correctness run enables copying. Production buffers cannot be mapped.
      async function checkOutput(d) {
        const { positions: output, stride, count } = host.geometry.get(d.id);
        if (!stride) throw Error('Resident output missing');
        const device = host.owner.device;
        const read = device.createBuffer({
          size: output.size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(output, 0, read, 0, output.size);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(GPUMapMode.READ);
        const bytes = read.getMappedRange();
        const same = (gpu, cpu, tolerance = 0) =>
          gpu.length === cpu.length && gpu.every((x, i) => Math.abs(x - Math.fround(cpu[i])) <= tolerance);
        if (
          !same(new Float32Array(bytes, 0, stride / 4), d.positions) ||
          !same(new Float32Array(bytes, stride, stride / 4), d.normals, 1e-6) ||
          !same(new Uint32Array(bytes, 2 * stride, count), d.indices)
        )
          throw Error('GPU mismatch ' + d.id);
        read.unmap();
        read.destroy();
      }

      async function draw(model, mode, cold, start) {
        const { device } = host.owner;
        const scene = fromDisplayMesh(model.mesh);
        // Isolate shaded solids. Thousands of individual edge draws would obscure the mesh cost.
        scene.lines = [];
        const resident = mode === 'resident';
        const create = device.createBuffer;
        if (cold && resident)
          device.createBuffer = (desc) =>
            create.call(
              device,
              desc.label === 'telos-prism' ? { ...desc, usage: desc.usage | GPUBufferUsage.COPY_SRC } : desc
            );
        const dispatches = host.metrics.prismDispatches;
        const upload = host.metrics.prismUploadBytes;
        const begin = performance.now();
        host.setScene(scene);
        host.fit();
        host.render();
        const submit = performance.now();
        await device.queue.onSubmittedWorkDone();
        const end = performance.now();
        const defs = model.mesh.definitions.filter((d) => d.residentPrism);
        if (
          errors.length ||
          (resident &&
            (host.metrics.residentDefinitions !== 3 ||
              host.metrics.prismDispatches !== dispatches + 3 ||
              defs.length !== 3 ||
              defs.some((d) => d.residentPrism.expanded)))
        )
          throw Error('Unexpected fallback or CPU expansion ' + (host.prismFallback ?? errors));
        if (cold && resident) {
          device.createBuffer = create;
          host.setScene(scene);
          if (host.metrics.prismDispatches !== dispatches + 3) throw Error('Recomputed retained wheels');
          const expandedBytes = defs.reduce((sum, d) => sum + host.geometry.get(d.id).positions.size, 0);
          console.log(JSON.stringify({ expandedBytes, planBytes: host.metrics.prismUploadBytes - upload }));
          for (const d of defs) await checkOutput(d);
        }
        // Aim 10 mm outboard of the east journal. A ray by its inboard
        // teeth crosses all three gear bounds and legitimately needs all three proxies.
        const pixel = host.camera.project([52, 0, 10]);
        const pickStart = performance.now();
        const hit = host.picker.pick(pixel);
        const firstPick = performance.now() - pickStart;
        if (!hit?.occurrenceId.endsWith('.East.Wheel') || hit.faceId == null)
          throw Error('East wheel pick failed');
        const identity = JSON.stringify([hit.occurrenceId, hit.faceId, hit.triangleIndex]);
        referencePick ??= identity;
        if (identity !== referencePick) throw Error('Changed pick ' + identity);
        if (cold) {
          const grid = [];
          for (let y = 160; y <= 480; y += 40)
            for (let x = 200; x <= 760; x += 40) {
              const sample = host.picker.pick([x, y]);
              grid.push(sample && [sample.occurrenceId, sample.faceId, sample.triangleIndex]);
            }
          referenceGrid ??= JSON.stringify(grid);
          if (referenceGrid !== JSON.stringify(grid)) throw Error('Changed grid picks');
          console.log('Pick', identity, 'grid hits', grid.filter(Boolean).length);
        }
        if (resident && !cold && !defs.some((d) => !d.residentPrism.expanded))
          throw Error('Picking one wheel expanded the entire assembly');
        host.setScene({ meshes: [], fields: [], lines: [] });
        if (host.geometry.size || host.metrics.residentDefinitions)
          throw Error('Retained abandoned geometry');
        const prepareAndDraw = model.timings.prism.totalMilliseconds + (end - begin);
        return {
          submit: submit - begin,
          draw: end - begin,
          firstFrame: end - start,
          prepareAndDraw,
          throughPick: prepareAndDraw + firstPick,
          firstPick,
          upload: host.metrics.prismUploadBytes - upload
        };
      }
      const medianOf =
        (warm) =>
        (k, samples = warm) => {
          const a = samples.map((r) => r[k]).sort((x, y) => x - y);
          if (a[0] === undefined) return undefined;
          const mid = Math.floor(a.length / 2);
          return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
        };
      if (edits) {
        // Match Helios. Keep the model and viewport alive across root and include edits.
        const cad = await Aetheris.create({
          worker: true,
          wasmUrl: '/runtime/',
          tessellation: telos ? 'resident' : undefined
        });
        const sourceName = 'stage.firmasm';
        const original = docs[sourceName];
        const wider = original.replace('BoreDiameter: 14mm', 'BoreDiameter: 16mm');
        const options = (source) => ({
          sourceName,
          projectDocuments: { ...docs, [sourceName]: source },
          performance: profile
        });
        const { model, diagnostics } = await cad.compile(original, options(original));
        if (!model) throw Error(JSON.stringify(diagnostics));
        async function render() {
          if (!host) return;
          const scene = fromDisplayMesh(model.mesh);
          scene.lines = [];
          host.setScene(scene);
          host.fit();
          host.render();
          await host.owner.device.queue.onSubmittedWorkDone();
          if (errors.length || host.metrics.residentDefinitions !== 3)
            throw Error('Expected three resident gears ' + (host.prismFallback ?? errors));
        }
        await render();
        async function edit(label, source, expected, dispatches) {
          const before = model.mesh.definitions;
          const prior = host?.metrics.prismDispatches;
          const start = performance.now();
          const result = await model.setSource(source, options(source));
          const total = performance.now() - start;
          if (!result.success) throw Error(JSON.stringify(result.diagnostics));
          await render();
          const firstFrame = host ? performance.now() - start : undefined;
          const changed = model.mesh.definitions.filter((d) => !before.includes(d)).map((d) => d.identity);
          const t = model.timings;
          const row = {
            label,
            total,
            firstFrame,
            compile: t.compileMilliseconds,
            mesh: t.meshMilliseconds + (t.prism?.totalMilliseconds ?? 0),
            rebuilt: t.reuse.rebuiltDefinitions,
            changed,
            dispatches: host ? host.metrics.prismDispatches - prior : undefined
          };
          console.log(JSON.stringify(row));
          if (
            (label !== 'recover' && t.reuse.rebuiltDefinitions !== expected.length) ||
            model.mesh.definitions.length !== 5 ||
            changed.length !== expected.length ||
            !expected.every((name) => changed.includes(name)) ||
            (host && row.dispatches !== dispatches) ||
            (profile && t.profile.counts['mesh.prepared'] !== expected.length)
          )
            throw Error('Unexpected invalidation on ' + label);
          return row;
        }
        await edit('warmup', wider, ['SunWheel'], 1);
        const samples = [];
        for (let i = 0; i < iterations; i++) {
          const source = i % 2 ? wider : original;
          samples.push(await edit('bore', source, ['SunWheel'], 1));
          samples.push(await edit('repeat', source, [], 0));
        }
        for (const label of ['bore', 'repeat']) {
          const group = samples.filter((r) => r.label === label);
          const median = medianOf(group);
          console.log(
            JSON.stringify({
              medianEdit: label,
              total: median('total'),
              compile: median('compile'),
              mesh: median('mesh'),
              firstFrame: host ? median('firstFrame') : undefined
            })
          );
        }
        const accepted = model.source;
        const bad = accepted.replace('Phase: 10deg', 'Phase: 0deg');
        const failure = await model.setSource(bad, options(bad));
        if (
          failure.success ||
          failure.diagnostics.filter((d) => d.code === 'firmament-gear-engagement-mismatch').length !== 6
        )
          throw Error('Expected six engagement errors');
        await edit('recover', accepted, [], 0);
        const deeper = accepted.replace('depth: 6mm', 'depth: 8mm');
        await edit('depth', deeper, ['Carrier<spec:layout>', 'ShoulderPin<grip:8mm>'], 0);
        docs['carrier.firmament'] = docs['carrier.firmament'].replace('radius: 53mm', 'radius: 54mm');
        await edit('include', deeper, ['Carrier<spec:layout>'], 0);
        await model.dispose();
        await cad.dispose();
        host?.dispose();
        return;
      }

      for (const mode of modes)
        sessions[mode] = await Aetheris.create({
          worker: true,
          wasmUrl: '/runtime/',
          tessellation: mode === 'kernel' ? undefined : mode
        });
      const rows = [];
      const cpuHashes = new Map();
      // Each worker pays one cold build. Rotate the order on subsequent fresh model sessions.
      for (let i = 0; i <= iterations; i++)
        for (const mode of [...modes.slice(i % 3), ...modes.slice(0, i % 3)]) {
          const start = performance.now();
          const { model, diagnostics } = await sessions[mode].compile(docs['stage.firmasm'], {
            sourceName: 'stage.firmasm',
            performance: profile,
            projectDocuments: docs
          });
          const ms = performance.now() - start;
          if (!model) throw Error(JSON.stringify(diagnostics));
          const t = model.timings;
          const row = {
            mode,
            i,
            total: ms,
            ...(host ? await draw(model, mode, i === 0, start) : {}),
            mesh: t.meshMilliseconds + (t.prism?.totalMilliseconds ?? 0),
            ...t.prism
          };
          console.log(JSON.stringify(row));
          if (profile) {
            let definition = 0;
            const phases = {};
            for (const sample of t.profile.phases) {
              if (!sample.name.startsWith('mesh.') && !sample.name.startsWith('web.assembly')) continue;
              const name =
                sample.name === 'mesh.definition'
                  ? sample.name + '.' + model.mesh.definitions[definition++].identity
                  : sample.name;
              phases[name] = (phases[name] ?? 0) + sample.inclusiveMilliseconds;
              if (name === 'web.assembly-display-mesh') phases.meshAllocatedBytes = sample.allocatedBytes;
            }
            if (definition !== model.mesh.definitions.length)
              throw Error('Missing definition timings. Rebuild the Aetheris SDK with mesh profiling.');
            row.phases = phases;
            console.log(JSON.stringify({ mode, i, phases }));
            // Hash after timing and drawing. Accessing arrays requests CPU proxies in resident mode.
            if (i === 0) {
              for (const d of model.mesh.definitions) {
                const data = new Blob([
                  d.positions,
                  d.normals,
                  d.indices,
                  JSON.stringify([d.ranges, d.edges])
                ]);
                const hash = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
                const meshHash = new Uint8Array(hash).toHex();
                console.log(JSON.stringify({ mode, id: d.id, meshHash }));
                if (mode === 'cpu') cpuHashes.set(d.id, meshHash);
                if (mode === 'resident' && cpuHashes.get(d.id) !== meshHash)
                  throw Error('Changed CPU proxy or topology metadata ' + d.id);
              }
            }
          }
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
        const warm = rows.filter((r) => r.mode === mode && r.i);
        const median = medianOf(warm);
        if (profile) {
          const samples = warm.map((r) => r.phases);
          const medianPhases = {};
          for (const key of Object.keys(samples[0])) medianPhases[key] = median(key, samples);
          console.log(JSON.stringify({ mode, medianPhases }));
        }
        console.log(
          JSON.stringify({
            mode,
            medianTotal: median('total'),
            ...(host
              ? {
                  submit: median('submit'),
                  draw: median('draw'),
                  firstFrame: median('firstFrame'),
                  firstPick: median('firstPick'),
                  prepareAndDraw: median('prepareAndDraw'),
                  throughPick: median('throughPick')
                }
              : {}),
            medianMesh: median('mesh'),
            medianExpansion: median('totalMilliseconds')
          })
        );
        await sessions[mode].dispose();
      }
      host?.dispose();
    },
    { docs, iterations, telos, profile, edits }
  );
} finally {
  await browser?.close();
  server.close();
}
