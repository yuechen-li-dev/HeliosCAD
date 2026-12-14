// node scripts/benchmark-field-edits.mjs [--aot] [--uniform | --texture]
// --baseline accepts the previous literal-specialized build as a timing control.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { serveSdk } from './benchmark-server.mjs';

const sources = ['fixtures/showcase/basic-bracket/bracket', 'fixtures/showcase/bracket/bracket',
  '../Aetheris/fixtures/Regression/AuthoringConvenience/round-stages']
  .map(id => readFileSync(id + '.firmament', 'utf8'));
const options = ['uniform', 'texture', 'baseline'].filter(k => process.argv.includes('--' + k));
if (options.length > 1) throw Error('Choose one layout or --baseline');
const baseline = options[0] === 'baseline';
const layout = baseline ? 'auto' : options[0] ?? 'auto';
const runtime = process.argv.includes('--aot') ? 'runtime-aot' : 'runtime';
const server = await serveSdk(baseline ? runtime + '-baseline' : runtime);
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  const page = await browser.newPage();
  page.on('console', m => console.log(m.text()));
  await page.goto('http://127.0.0.1:' + server.address().port);
  console.log(runtime, browser.version(), layout);
  await page.evaluate(async ({ sources, baseline, layout }) => {
    const { Aetheris } = await import('/index.js');
    const { TelosHost, fromDisplayMesh } = await import('/telos/index.js');
    const errors = [];
    const host = await TelosHost.create(document.body.appendChild(document.createElement('canvas')), e => errors.push(e));
    host.resize(960, 640, 1);
    host.background = [0, 0, 0, 1];
    const { device, resources } = host.owner;
    const check = (ok, message) => { if (!ok || errors.length) throw Error([message, ...errors].join(' ')); };
    const fieldDisplay = layout === 'texture' ? 'deferred-texture' : 'deferred';
    const cad = await Aetheris.create({ worker: true, fieldDisplay });
    console.log('GPU', device.adapterInfo.vendor, device.adapterInfo.architecture);
    const frame = async scene => {
      host.setScene({ ...scene, lines: [] });
      if (host.scene.fields.length !== scene.fields.length) await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('field validation timeout')), 10000);
        host.onFieldValidated = () => { clearTimeout(timeout); resolve(); };
      });
      host.render();
      await device.queue.onSubmittedWorkDone();
      check(host.scene.fields.length === scene.fields.length, 'unexpected mesh fallback');
    };
    const read = () => {
      // Copy the presented texture before the browser retires this frame.
      host.render();
      return host.readPixels();
    };
    const solid = (pixels, point) => {
      const [x, y] = host.camera.project(point);
      const i = 4 * (Math.floor(y) * 960 + Math.floor(x));
      return Math.max(...pixels.slice(i, i + 3)) > 8;
    };
    const cases = [
      ['width', n => sources[0].replace('width: Length = 20mm', 'width: Length = ' + n + 'mm'), [20, 26, 18, 24, 22, 28, 16, 30]],
      ['diameter', n => sources[1].replace('Diameter: 8mm', 'Diameter: ' + n + 'mm'), [8, 12, 6, 10, 4, 14, 5, 16]],
      ['round', n => sources[2].replaceAll('Round(5mm)', 'Round(' + n + 'mm)'), [5, 9, 3, 8, 4, 11, 6, 12]],
    ];
    for (const [name, source, sizes] of cases) {
      const { model } = await cad.compile(source(sizes[0]));
      const scene = () => fromDisplayMesh(model.mesh);
      const original = scene();
      const first = original.fields[0];
      const { camera } = host;
      camera.mode = 'orthographic';
      camera.position.set(0, 0, 120);
      camera.target.set(0, 0, 0);
      camera.up.set(0, 1, 0);
      camera.span = 72;
      camera.near = .1;
      camera.far = 500;
      camera.update();
      await frame(original);
      if (layout !== 'auto') {
        const bindings = first.artifact.bindings;
        const bytes = first.parameters.length * 4;
        check(layout === 'uniform'
          ? bindings.length === 1 && bindings[0].byteSize === 32 + bytes
          : bindings.length === 3 && bindings[1].byteSize === bytes,
          'requested binding layout unavailable: ' + layout);
      }
      if (!baseline) {
        check(host.needsFieldFallback({ ...first, parameters: first.parameters.slice(4) }), 'accepted truncated row');
        check(host.needsFieldFallback({ ...first, parameters: [] }), 'accepted empty values');
        check(host.needsFieldFallback({ ...first, parameters: first.parameters.map(() => NaN) }), 'accepted NaN');
      }
      const id = first.artifact.shaderId;
      const module = resources.modules.get(id)?.module;
      const pipeline = [...resources.pipelines].find(([k]) => JSON.parse(k)[0] === id)?.[1];
      check(module && pipeline, 'missing initial pipeline');
      const times = [], generations = [];
      const identities = new Set([first.artifact.sourceIdentity]);
      for (const n of sizes.slice(1)) {
        const start = performance.now();
        const edit = await model.setSource(source(n));
        check(edit.success && model.displayMeshDeferred, name + ' edit rejected');
        const current = scene();
        await frame(current);
        times.push(performance.now() - start);
        const { shader } = model.mesh.definitions[0];
        generations.push(shader.generationMilliseconds);
        identities.add(shader.artifact.sourceIdentity);
        if (!baseline) {
          check(shader.cacheHit && shader.generationMilliseconds === 0 && shader.artifact.shaderId === id,
            name + ' rebuilt shader');
          check(resources.modules.get(id)?.module === module && [...resources.pipelines.values()].includes(pipeline),
            name + ' lost pipeline');
        }
        const pixels = await read();
        if (name === 'width') {
          check(solid(pixels, [15, -n + .5, 3]) && !solid(pixels, [15, -n - .5, 3]), 'stale width');
        } else if (name === 'diameter') {
          check(!solid(pixels, [n / 2 - .4, 0, 8]) && solid(pixels, [n / 2 + .4, 0, 8]), 'stale bore');
        } else {
          const s = n * (1 - Math.SQRT1_2);
          check(!solid(pixels, [30 - s + .3, 15 - s + .3, 4]) &&
            solid(pixels, [30 - s - .3, 15 - s - .3, 4]), 'stale corner');
        }
      }
      check(identities.size === sizes.length, 'stale geometry identity');
      if (name === 'diameter') {
        // Draw the original and edited bore simultaneously. x=6 lies in
        // material on the original and in the opening on the wider one.
        const pair = [first, scene().fields[0]].map((field, i) => ({ ...field,
          identity: { ...field.identity, occurrenceId: 'plate' + i },
          transform: [1,0,0,0, 0,1,0,0, 0,0,1,0, i ? 28 : -28,0,0,1] }));
        await frame({ ...original, fields: pair });
        const pixels = await read();
        check(solid(pixels, [-22, 0, 8]) && !solid(pixels, [34, 0, 8]), 'shared values across draws');
      }
      const median = values => values.sort((a,b) => a - b)[3];
      console.log(name, JSON.stringify({ edits: times.length, medianMs: median(times),
        medianGenerationMs: median(generations), samePipeline: [...resources.pipelines.values()].includes(pipeline) }));
      await model.dispose();
    }
    await cad.dispose();
    host.dispose();
  }, { sources, baseline, layout });
} finally {
  await browser?.close();
  server.close();
}
