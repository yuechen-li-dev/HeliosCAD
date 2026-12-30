// Run from HeliosCAD after the production SDK and editor build.
// JSONL goes to stdout. A failed check always exits nonzero.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serveSdk } from './benchmark-server.mjs';
import { preview } from 'vite';

const flags = process.argv.slice(2);
const faces = flags.includes('--faces');
const edges = flags.includes('--edges');
const distributed = flags.includes('--distributed');
const profile = flags.includes('--profile');
const collision = flags.includes('--collision');
// A capacity probe may keep observing a late build. Keep the original budget verdict.
const observeLate = flags.includes('--observe-late');
const openBudgetMs = 110000;
const [lane, name, seconds = '0', iterations = '1'] = flags.filter((arg) => !arg.startsWith('--'));
if (
  !['packet', 'sdk', 'editor', 'webgl'].includes(lane) ||
  !/^(boxes|line)-\d+(-v\d+)?(-expanded)?(-baked)?$/.test(name)
)
  throw new Error('Expected packet|sdk|editor|webgl line-100 [orbitSeconds] [iterations]');
if (
  ![seconds, iterations].every((n) => Number.isSafeInteger(Number(n))) ||
  Number(seconds) < 0 ||
  Number(iterations) < 1
)
  throw new Error('Expected nonnegative orbit seconds and positive iterations');
const root = resolve('../Aetheris/artifacts/local/large-assembly');
const folder = resolve(root, name);
const source = (edit) => readFileSync(resolve(folder, edit + '.firmament'), 'utf8');
const leaves = JSON.parse(readFileSync(resolve(folder, 'base.json'))).leaves;
const expected = Object.keys(leaves).length;
const boxes = name.startsWith('boxes');
if (collision && (boxes || !['editor', 'sdk'].includes(lane)))
  throw new Error('--collision requires an editor or SDK conveyor run');
const server = ['packet', 'sdk'].includes(lane)
  ? await serveSdk('runtime-aot')
  : await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const port = (server.httpServer ?? server).address().port;
let browser, page, deadline;
const report = (data) => console.log(JSON.stringify({ lane, name, faces, edges, distributed, profile, ...data }));
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  page = await browser.newPage({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(90000);
  deadline = setTimeout(
    () => {
      console.error('Browser deadline exceeded');
      void browser.close();
    },
    ((observeLate ? 270 : 120) + Number(seconds) * 2) * 1000
  );
  deadline.unref();
  page.on('pageerror', (e) => console.error('pageerror', e.message.slice(0, 300)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 300));
  });
  await page.exposeFunction('recordResult', report);
  await page.exposeFunction('saveView', (view) =>
    page.locator('canvas').screenshot({ path: resolve(root, lane + '-' + name + '-' + view + '.png') })
  );
  await page.goto('http://127.0.0.1:' + port + (['editor', 'webgl'].includes(lane) ? '/local' : '/'));
  report({ stage: 'browser', version: browser.version() });
  if (lane === 'sdk' || lane === 'packet') {
    const edits =
      lane === 'sdk' && Number(iterations) > 1
        ? ['base', 'move', ...(boxes ? [] : ['single', 'shared']), 'base']
        : [];
    const inputs = Object.fromEntries(['base', ...edits].map((k) => [k, source(k)]));
    if (collision) inputs.eccentric = source('eccentric');
    if (lane === 'packet')
      await page.route('**/display.json', (r) =>
        r.fulfill({ path: resolve(folder, 'display.json'), contentType: 'application/json' })
      );
    await page.evaluate(
      async ({ inputs, edits, expected, boxes, seconds, iterations, packet }) => {
        const { Aetheris } = await import('/index.js');
        const { TelosHost, fromDisplayMesh } = await import('/telos/index.js');
        const now = () => performance.now();
        const frame = () => new Promise((r) => requestAnimationFrame(r));
        const errors = [];
        const canvas = document.body.appendChild(document.createElement('canvas'));
        const host = await TelosHost.create(canvas, (message) => errors.push(message));
        host.resize(1280, 720, 1);
        const info = host.owner.adapter.info;
        const queue = host.owner.device.queue;
        await window.recordResult({
          stage: 'gpu',
          vendor: info.vendor,
          arch: info.architecture,
          software: info.isFallbackAdapter
        });
        const begin = now();
        const cad = packet
          ? null
          : await Aetheris.create({ worker: true, wasmUrl: '/runtime/', fieldDisplay: 'mesh' });
        const opts = (text) => ({
          sourceName: 'plant.firmament',
          projectDocuments: { 'plant.firmament': text },
          performance: true
        });
        const boot = now() - begin;
        const start = now();
        const { model, diagnostics } = packet
          ? { model: { mesh: await (await fetch('/display.json')).json(), timings: {} } }
          : await cad.compile(inputs.base, opts(inputs.base));
        const compile = now() - start;
        if (!model) throw Error(JSON.stringify(diagnostics).slice(0, 500));
        const verify = (edit = 'base') => {
          const leaves = model.mesh.occurrences.filter((o) => o.definitionId);
          if (leaves.length !== expected || new Set(leaves.map((o) => o.id)).size !== expected)
            throw Error('Wrong leaf count');
          const cell = leaves.find((o) => o.id.endsWith('.M0000.' + (boxes ? 'B00' : 'R0NBoltA')));
          const x = (boxes ? -270 : -301) + (edit === 'move' ? 10 : 0);
          if (!cell || Math.abs(cell.transform[12] - x) > 1e-7) throw Error('Wrong placement');
          if (!boxes) {
            const bolts = leaves.filter((o) => /Bolt[AB]$/.test(o.id));
            const tall = new Set(
              model.mesh.definitions
                .filter((d) => {
                  let height = 0;
                  for (let i = 2; i < d.positions.length; i += 3) height = Math.max(height, d.positions[i]);
                  return Math.abs(height - 10) < 1e-6;
                })
                .map((d) => d.id)
            );
            if (
              bolts.length !== expected * 0.32 ||
              bolts.some(
                (o) => tall.has(o.definitionId) !== (edit === 'shared' || (edit === 'single' && o === cell))
              )
            )
              throw Error('Wrong bolt variants');
          }
          return leaves;
        };
        const leaves = verify();

        const phases = {};
        for (const p of model.timings.profile?.phases ?? [])
          phases[p.name] = (phases[p.name] ?? 0) + p.inclusiveMilliseconds;
        await window.recordResult({
          stage: packet ? 'packet' : 'wasm',
          boot,
          compile,
          definitions: model.mesh.definitions.length,
          leaves: leaves.length,
          phases,
          worker: model.workerTiming,
          counts: model.timings.profile?.counts
        });
        // Force the same triangle representation on both passes. The editor lane keeps product defaults.
        function adapt() {
          return fromDisplayMesh({
            ...model.mesh,
            definitions: model.mesh.definitions.map((d) => ({ ...d, cir: undefined }))
          });
        }
        const t = now();
        const scene = adapt();
        const adaptMs = now() - t;
        if (scene.meshes.length !== expected || !scene.lines.length) throw Error('Incomplete display scene');
        const cam = host.camera;
        const modules = expected / 100;
        const center = [340 * (Math.min(10, modules) - 1), 300 * (Math.ceil(modules / 10) - 1), 50];
        const span = Math.max(650, 395 * Math.min(10, modules), 630 * Math.ceil(modules / 10));
        function pose(close = false) {
          const p = close ? [0, 0, 50] : center;
          cam.target.set(...p);
          cam.position.set(p[0], p[1], p[2] + 12000);
          cam.up.set(0, 1, 0);
          cam.mode = 'orthographic';
          cam.span = close ? 650 : span;
          cam.near = 1;
          cam.far = 30000;
          cam.update();
        }
        const stats = (values) => {
          const a = [...values].sort((x, y) => x - y);
          const q = (f) => a[Math.ceil(a.length * f) - 1];
          return { n: a.length, median: q(0.5), p95: q(0.95), max: a.at(-1) };
        };
        for (const edges of [false, true]) {
          const t0 = now();
          host.setScene(edges ? scene : { ...scene, lines: [] });
          pose();
          const setup = now() - t0;
          host.render();
          await queue.onSubmittedWorkDone();
          const ready = now() - t0;
          const metrics = { ...host.metrics };
          if (metrics.culled !== 0 || metrics.instances !== expected || !metrics.draws)
            throw Error('Incomplete full-scene view');
          const intervals = [],
            encode = [];
          if (seconds > 0) {
            cam.orbit(0.2, 0.45);
            const t1 = await frame();
            let last = t1;
            while (last - t1 < seconds * 1000) {
              const before = now();
              cam.orbit(0.006, 0);
              host.render();
              encode.push(now() - before);
              const next = await frame();
              intervals.push(next - last);
              last = next;
            }
            await queue.onSubmittedWorkDone();
          }
          pose(true);
          host.render();
          await queue.onSubmittedWorkDone();
          const close = { ...host.metrics };
          const picks = [];
          for (let i = 0; i < (seconds ? 100 : 1); i++) {
            const index = i % 8;
            const key = boxes ? 'B0' + index : 'R' + index + 'NBoltA';
            const pos = boxes ? [60 * index - 270, edges ? -206 : -216, 20] : [80 * index - 301, 220, 112];
            const pixel = cam.project(pos);
            const then = now();
            const hit = host.picker.pick(pixel, 'face');
            picks.push(now() - then);
            if (!hit?.occurrenceId.endsWith('.M0000.' + key) || hit.faceId == null)
              throw Error('Wrong pick ' + key + ' ' + JSON.stringify(hit).slice(0, 300));
          }
          if (host.picker.pick(cam.project([-450, 0, 0]), 'face')) throw Error('Unexpected hit in empty space');
          await window.recordResult({
            stage: 'telos',
            edges,
            lines: scene.lines.length,
            adaptMs,
            setup,
            ready,
            metrics,
            close,
            frame: stats(intervals),
            encode: stats(encode),
            picks: stats(picks),
            errors
          });
        }
        // Keep screenshot readback out of the timed camera and picking loops.
        if (packet) {
          for (const close of [false, true]) {
            pose(close);
            cam.orbit(0, 0.6);
            host.render();
            await queue.onSubmittedWorkDone();
            await frame();
            await window.saveView(close ? 'detail' : 'whole');
          }
        }
        for (let round = 1; round < iterations; round++)
          for (const edit of edits) {
            const text = inputs[edit],
              then = now();
            const update = await model.setSource(text, opts(text));
            const sdk = now() - then;
            if (!update.success) throw Error(JSON.stringify(update.diagnostics).slice(0, 300));
            verify(edit);
            host.setScene(adapt());
            host.render();
            await queue.onSubmittedWorkDone();
            await window.recordResult({
              stage: 'edit',
              round,
              edit,
              sdk,
              ready: now() - then,
              worker: model.workerTiming,
              counts: model.timings.profile?.counts
            });
          }
        if (inputs.eccentric) {
          const failed = await model.setSource(inputs.eccentric, opts(inputs.eccentric));
          const msg = failed.diagnostics.find((d) => d.code === 'assembly-solid-overlap')?.message;
          const prefix = 'Plant.M' + String(expected / 100 - 1).padStart(4, '0') + '.R7';
          if (failed.success || !msg?.includes(prefix + 'NCollar') || !msg.includes(prefix + 'Shaft'))
            throw Error('Wrong collision ' + JSON.stringify(failed.diagnostics).slice(0, 500));
          const restored = await model.setSource(inputs.base, opts(inputs.base));
          if (!restored.success) throw Error('Failed to restore assembly');
          verify();
          await window.recordResult({ stage: 'collision', msg, restored: true });
        }
        await model.dispose?.();
        await cad?.dispose();
        host.dispose();
        if (errors.length) throw Error(errors[0]);
      },
      {
        inputs,
        edits: lane === 'packet' ? [] : edits,
        packet: lane === 'packet',
        expected,
        boxes,
        seconds: Number(seconds),
        iterations: Number(iterations)
      }
    );
  } else {
    await editor();
  }
} catch (error) {
  report({ stage: 'failure', message: String(error).slice(0, 600) });
  if (page && !page.isClosed())
    await page
      .screenshot({ path: resolve(root, lane + '-' + name + '-error.png'), timeout: 5000 })
      .catch(() => {});
  throw error;
} finally {
  clearTimeout(deadline);
  await browser?.close();
  await server.close();
}

async function editor() {
  if (lane === 'webgl') {
    await page.evaluate(() => localStorage.setItem('helios.viewport.renderer', 'webgl'));
    await page.reload();
  }
  const button = (label) => page.getByRole('button', { name: label, exact: true });
  await page.waitForFunction(() => document.querySelector('.status-ready')?.textContent === 'Ready');
  const file = page.getByRole('banner').locator('input[type=file]').first();

  await file.waitFor({ state: 'attached' });
  await page.evaluate(() => {
    window.tasks = [];
    new PerformanceObserver((list) =>
      window.tasks.push(...list.getEntries().map((e) => [e.startTime, e.duration]))
    ).observe({ type: 'longtask' });
    window.openStart = performance.now();
  });
  await file.setInputFiles({
    name: 'plant.firmament',
    mimeType: 'text/plain',
    buffer: Buffer.from(source('base'))
  });
  await page.locator('.workspace-identity small').filter({ hasText: 'plant.firmament' }).waitFor();
  const canvas = page.locator('[data-testid="viewport"] canvas').first();
  await canvas.waitFor();
  const backend = await page.locator('[data-display-host]').first().getAttribute('data-display-host');
  if (backend !== (lane === 'editor' ? 'three-telos' : 'transitional-webgl'))
    throw Error('Actual renderer ' + backend);
  const sample = await page.evaluate(
    async ({ expected, backend, openBudgetMs, observeLate }) => {
      const start = performance.now();
      const until = start + openBudgetMs;
      let late = false;
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      let state;
      while (true) {
        await frame();
        const c = document.querySelector('[data-testid="viewport"] canvas');
        state = JSON.parse(c?.getAttribute('data-surface-inspection') ?? '{}');
        const ready = document.querySelector('.status-ready')?.textContent;
        const visible = state.visibleMeshes + state.visibleFields;
        if (!late && performance.now() > until) {
          late = true;
          await window.recordResult({ stage: 'budget-exceeded', openBudgetMs, ready, visible });
        }
        if (
          ready === 'Ready' &&
          (backend === 'three-telos'
            ? visible === expected
            : state.camera &&
              document
                .querySelector('.statusbar')
                .textContent.includes(expected + expected / 100 + 1 + ' occurrences'))
        )
          break;
        if (
          (late && (!observeLate || performance.now() - start > 240000)) ||
          /Build failed|Needs attention/.test(ready)
        )
          throw Error(JSON.stringify({ state, ready, tail: document.body.innerText.slice(-320) }));
      }
      const scene = performance.now() - window.openStart;
      await frame();
      await frame();
      return {
        stage: 'open',
        withinBudget: !late,
        backend,
        scene,
        framesReady: performance.now() - window.openStart,
        state,
        longestTask: Math.max(0, ...window.tasks.map((e) => e[1])),
        tasks: window.tasks.length
      };
    },
    { expected, backend, openBudgetMs, observeLate }
  );
  report(sample);
  await page.screenshot({ path: resolve(root, lane + '-' + name + '.png') });
  if (collision) {
    const open = (edit) =>
      file.setInputFiles({ name: edit + '.firmament', mimeType: 'text/plain', buffer: Buffer.from(source(edit)) });
    const prefix = 'Plant.M' + String(expected / 100 - 1).padStart(4, '0') + '.R7';
    await open('eccentric');
    const warning = page.getByText("'" + prefix + "NCollar' and '" + prefix + "Shaft' overlap", { exact: false }).first();
    await warning.waitFor({ timeout: 30000 });
    const msg = await warning.innerText();
    await page.screenshot({ path: resolve(root, lane + '-' + name + '-collision.png') });
    await open('base');
    await page.locator('.workspace-identity small').filter({ hasText: 'base.firmament' }).waitFor();
    await page.waitForFunction(() => document.querySelector('.status-ready')?.textContent === 'Ready');
    await warning.waitFor({ state: 'detached' });
    report({ stage: 'collision', msg, restored: true });
  }
  if (lane === 'webgl') return;
  if (edges && (!boxes || faces)) throw Error('--edges needs boxes without --faces');
  if (edges) await button('Edges').click();
  if (faces) await button('Faces').click();
  await button('Top').click();
  await page.waitForTimeout(400);
  const { TelosCamera } = await import('@aetheris/three-telos');
  const rect = await canvas.boundingBox();
  const state = JSON.parse(await canvas.getAttribute('data-surface-inspection')).camera;
  const cam = new TelosCamera();
  cam.mode = state.mode;
  cam.span = state.span;
  for (const key of ['position', 'target', 'up']) cam[key].fromArray(state[key]);
  cam.resize(rect.width, rect.height);
  const cdp = profile ? await page.context().newCDPSession(page) : null;
  if (cdp) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.start');
  }
  // The assembly recipe supplies the target independently of renderer IDs
  // and projected mesh bounds. Keep clear of the floating selection card.
  const targets = [];
  for (const [path, [, x, y, z]] of Object.entries(leaves)) {
    if (!(boxes ? /\.B0[0-7]$/ : /\.R[0-7]Tube$/).test(path)) continue;
    if (!distributed && !path.startsWith('Plant.M0000.')) continue;
    const pixel = cam.project(boxes ? [x, y + (edges ? 10 : 0), z + 20] : [x, y + 195, z + 25]);
    if (distributed && pixel[0] > rect.width - 325 && pixel[1] < 235) continue;
    targets.push({key: path, pixel});
  }
  if (!targets.length) throw Error('No visible recipe targets');
  const count = Number(iterations);
  if (distributed && count > targets.length) throw Error('More picks than distinct visible targets');
  for (let i = 0; i < count; i++) {
    const {key, pixel} = targets[distributed ? Math.floor(i * targets.length / count) : i % targets.length];
    const x = rect.x + pixel[0],
      y = rect.y + pixel[1];
    if (pixel[0] < 0 || pixel[0] > rect.width || pixel[1] < 0 || pixel[1] > rect.height)
      throw Error('Target outside canvas');
    await page.evaluate(() => { window.moveStart = performance.now(); });
    await page.mouse.move(x, y);
    const hoverMs = await page.evaluate(() => performance.now() - window.moveStart);
    await page.evaluate(() => {
      window.pickStart = performance.now();
    });
    await page.mouse.click(x, y);
    // Query in-page. A remote element handle can serialize megabytes of
    // renderer diagnostics through DevTools before executing the callback.
    const picked = await page.evaluate(async ({ key, edges, expectedTopology }) => {
      const c = document.querySelector('[data-testid="viewport"] canvas');
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      let hit;
      do {
        await frame();
        hit = JSON.parse(c.getAttribute('data-topology-highlight') ?? '{}');
        if (hit.occurrence === 'assembly-instance:' + key && hit.targets === 1 && hit.edge === expectedTopology &&
            hit.edges === Number(edges) && (edges ? hit.faces === 0 : hit.faces > 0) && hit.bodies === 0) {
          await frame();
          return { stage: 'highlight', key, hit, ms: performance.now() - window.pickStart };
        }
      } while (performance.now() - window.pickStart < 5000);
      throw Error('Missed ' + key + ' ' + JSON.stringify(hit));
    }, { key, edges, expectedTopology: edges ? 'edge:7' : boxes ? 'face:2' : 'face:3' });
    report({ ...picked, hoverMs });
    if (i === count - 1) await page.screenshot({ path: resolve(root, lane + '-' + name + '-picked.png') });
  }
  if (flags.includes('--inspect-pick')) {
    await page.mouse.move(10, 10);
    await button('Fit selection').click();
    await page.waitForTimeout(450);
    await page.screenshot({path: resolve(root, lane + '-' + name + '-fit.png')});
    report({stage:'fit', display: await page.evaluate(() => {
      const canvas = document.querySelector('[data-testid="viewport"] canvas');
      const { fields, meshSurfaces } = JSON.parse(canvas.dataset.telosDisplay);
      return {fields, meshSurfaces, fieldDraws: canvas.dataset.telosFieldDraws, camera: JSON.parse(canvas.dataset.surfaceInspection).camera};
    })});
  }
  if (cdp) {
    const trace = await cdp.send('Profiler.stop');
    writeFileSync(resolve(root, lane + '-' + name + '.cpuprofile'), JSON.stringify(trace.profile));
    await cdp.detach();
  }
}
