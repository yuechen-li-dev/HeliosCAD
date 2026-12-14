// node scripts/benchmark-fields.mjs [--aot] [--uniform | --texture | --paired]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { serveSdk } from './benchmark-server.mjs';

const sources = ['bracket/bracket', 'checked-plate/05-checked-plate', 'basic-bracket/bracket']
  .map(id => readFileSync('fixtures/showcase/' + id + '.firmament', 'utf8'));
for (const id of ['Regression/AuthoringConvenience/round-stages', 'Canonical/Learn/02-bracket-profile',
  'Canonical/Boundary2/closed-ellipse-extrusion']) {
  sources.push(readFileSync('../Aetheris/fixtures/' + id + '.firmament', 'utf8'));
}
const options = ['uniform', 'texture', 'paired'].filter(k => process.argv.includes('--' + k));
if (options.length > 1) throw Error('Choose one layout or --paired');
const layout = options[0] ?? 'auto';
const runtime = process.argv.includes('--aot') ? 'runtime-aot' : 'runtime';
const server = await serveSdk(runtime);
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  const page = await browser.newPage();
  page.on('console', m => console.log(m.text()));
  await page.goto('http://127.0.0.1:' + server.address().port);
  console.log(runtime, browser.version(), layout);
  await page.evaluate(async ({ sources, layout }) => {
    const { Aetheris } = await import('/index.js');
    const { TelosHost, fromDisplayMesh, materialFromAppearance } = await import('/telos/index.js');
    const errors = [];
    const host = await TelosHost.create(document.body.appendChild(document.createElement('canvas')), e => errors.push(e));
    host.resize(960, 640, 1);
    const { device } = host.owner;
    console.log('GPU', device.adapterInfo.vendor, device.adapterInfo.architecture);
    const check = (ok, message) => { if (!ok || errors.length) throw Error([message, ...errors].join(' ')); };
    const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const submit = async () => { host.render(); await device.queue.onSubmittedWorkDone(); };
    async function depth(scene) {
      // Read back the same ray through the bore, on the plate and through a nearer occluder.
      host.camera.position.set(0, 0, 105);
      host.camera.target.set(0, 0, 4);
      host.camera.up.set(0, 1, 0);
      host.camera.span = 60;
      host.camera.near = .1;
      host.camera.far = 500;
      const plane = z => ({
        identity: { occurrenceId: 'plane' }, material: materialFromAppearance({ baseColor: [0.05, .9, .1] }),
        definition: { id: 'plane' + z, positions: [-30,-30,z, 30,-30,z, 30,30,z, -30,30,z],
          normals: [0,0,1, 0,0,1, 0,0,1, 0,0,1], indices: [0,1,2, 2,3,0] }
      });
      for (const mode of ['perspective', 'orthographic']) {
        host.camera.mode = mode;
        host.camera.update();
        const read = async meshes => {
          host.setScene({ ...scene, meshes, lines: [] });
          host.render();
          const pixels = await host.readPixels();
          return [0, 10].map(x => {
            const [u, v] = host.camera.project([x, 0, 8]);
            const i = (Math.floor(v) * 960 + Math.floor(u)) * 4;
            return [...pixels.slice(i, i + 3)];
          });
        };
        const alone = await read([]), behind = await read([plane(-2)]), front = await read([plane(12)]);
        const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
        check(same(behind[0], front[0]) && !same(behind[0], alone[0])
          && same(behind[1], alone[1]) && !same(behind[1], front[1]), mode + JSON.stringify({ alone, behind, front }));
      }
      host.camera.mode = 'perspective';
      host.camera.position.set(70, 70, 74);
      host.camera.up.set(0, 0, 1);
    }
    // Compare actual WebGPU coverage, independent of shading. Look along
    // the extrusion axis to expose inner loops, then obliquely at the walls.
    const masks = new Map();
    host.background = [0, 0, 0, 1];
    const fit = (index, axial) => {
      const xz = index === 2;
      host.camera.mode = axial ? 'orthographic' : 'perspective';
      host.camera.position.set(...(axial ? (xz ? [0, -100, 0] : [0, 0, 100]) : [70, -70, 74]));
      host.camera.target.set(0, 0, 0);
      host.camera.up.set(0, axial && !xz ? 1 : 0, axial && !xz ? 0 : 1);
      host.camera.update();
      host.fit();
    };
    async function compare(index, field, axial) {
      fit(index, axial);
      host.render();
      const pixels = await host.readPixels();
      const mask = new Uint8Array(pixels.length / 4);
      let area = 0, changed = 0, interior = 0;
      const key = index + '/' + axial;
      const reference = masks.get(key);
      for (let i = 0; i < mask.length; i++) {
        const j = i * 4;
        mask[i] = Number(Math.max(pixels[j], pixels[j + 1], pixels[j + 2]) > 8);
        area += mask[i];
        if (reference && mask[i] !== reference[i]) changed++;
      }
      check(area > 5000 && field === !!reference, 'empty or missing reference ' + key);
      if (!field) masks.set(key, mask);
      else {
        // Raster MSAA and centre-sampled rays differ on boundary pixels.
        // Count disagreements outside the one-pixel contour band separately.
        for (let i = 0; i < mask.length; i++) {
          if (reference[i] === mask[i]) continue;
          if ([-961, -960, -959, -1, 1, 959, 960, 961].every(d => reference[i + d] === reference[i])) interior++;
        }
        console.log('silhouette', key, JSON.stringify({ area, changed, interior }));
        check(!interior, 'field and mesh silhouettes diverged ' + key);
      }
    }
    let reference, bracketReference;
    const modes = layout === 'paired' ? ['deferred-texture', 'deferred']
      : [layout === 'texture' ? 'deferred-texture' : 'deferred'];
    const pairs = new Map();
    for (const fieldDisplay of ['mesh', ...modes]) {
      const cad = await Aetheris.create({ worker: true, fieldDisplay });
      const field = fieldDisplay !== 'mesh';
      for (const [index, source] of sources.entries()) {
        const samples = [];
        const fallback = index === sources.length - 1;
        for (let n = 0; n < (fallback ? 1 : 8); n++) {
          const start = performance.now();
          const { model, diagnostics } = await cad.compile(source, { performance: true });
          check(model, JSON.stringify(diagnostics));
          const definition = model.mesh.definitions[0];
          const scene = fromDisplayMesh(model.mesh);
          const expected = field && !fallback;
          check(model.displayMeshDeferred === expected && (definition.indices.length === 0) === expected, 'wrong path ' + index + ' ' + JSON.stringify(definition.shader?.reason));
          check(scene.lines.length > 0, 'outlines absent');
          if (expected) check(!model.timings.profile.phases.some(p => p.name === 'web.tessellation'), 'eager tessellation');
          host.setScene({ ...scene, lines: [] });
          fit(index, false);
          if (expected && !host.scene.fields.length) {
            await new Promise((resolve, reject) => {
              const timeout = setTimeout(() => reject(Error('GPU validation timeout')), 10000);
              host.onFieldValidated = () => { clearTimeout(timeout); resolve(); };
            });
          }
          await submit();
          const first = performance.now() - start;
          check(host.scene.fields.length === Number(expected), 'shader fallback');
          if (expected && layout !== 'auto') {
            const { bindings, wgsl } = definition.shader.artifact;
            const bytes = scene.fields[0].parameters.length * 4;
            const sampled = wgsl.includes('textureSample');
            check(fieldDisplay === 'deferred'
              ? !sampled && bindings.length === 1 && bindings[0].byteSize === 32 + bytes
              : sampled && bindings.length === 3 && bindings[1].byteSize === bytes,
              'unexpected shader layout ' + index);
          }
          const drawStart = performance.now();
          for (let i = 0; i < 10; i++) host.render();
          await device.queue.onSubmittedWorkDone();
          const draw = (performance.now() - drawStart) / 10;
          const before = performance.now();
          await Promise.all([model.ensureDisplayMesh(), model.ensureDisplayMesh()]);
          const proxy = performance.now() - before;
          const full = model.mesh.definitions[0];
          check(full.indices.length && !full.deferredMesh && full.id === definition.id, 'proxy missing');
          if (n === 0) {
            console.log(JSON.stringify({ fieldDisplay, index, first, draw, proxy, bindings: definition.shader?.artifact?.bindings, shader: definition.shader?.generationMilliseconds,
              triangles: definition.indices.length / 3, edges: scene.lines.length, bytes: model.timings.bridge.binaryBytes }));
            if (expected && layout === 'paired') {
              const pair = pairs.get(index) ?? {};
              pair[fieldDisplay === 'deferred' ? 'uniform' : 'texture'] = { ...scene, lines: [] };
              pairs.set(index, pair);
            }
            if (expected && index === 0) await depth(scene);
            if (index >= 2 && !fallback) {
              await compare(index, field, true);
              await compare(index, field, false);
            }
            if (index === 2 && expected) {
              const old = full.cir.structuralIdentity;
              await model.setSource(source.replace('width: Length = 20mm', 'width: Length = 26mm'));
              const next = model.mesh.definitions[0].cir;
              check(model.displayMeshDeferred && next.minimumMm[1] === -26 && old !== next.structuralIdentity,
                'trace edit did not update the field');
            }
          } else samples.push({ first, draw, proxy });
          await model.dispose();
        }
        if (!fallback) console.log(fieldDisplay, index, 'warm median ms', JSON.stringify(Object.fromEntries(
          ['first', 'draw', 'proxy'].map(k => [k, median(samples.map(s => s[k]))]))));
      }
      // Export directly from the initial packet, without first picking. Compare
      // complete GLB bytes and every identity before and after proxy delivery.
      const { model } = await cad.compile(sources[0]);
      const before = model.geometrySourceMap();
      const [{ bytes }] = await model.exportArtifacts(['glb']);
      const glb = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      check(glb.getUint32(0, true) === 0x46546c67 && glb.getUint32(8, true) === bytes.length, 'GLB header');
      const doc = JSON.parse(new TextDecoder().decode(bytes.slice(20, 20 + glb.getUint32(12, true))));
      check(doc.meshes.some(m => m.primitives.some(p => doc.accessors[p.attributes.POSITION].count > 0)), 'empty GLB');
      if (!field) reference = bytes;
      else {
        check(model.displayMeshDeferred && reference.length === bytes.length && reference.every((b, i) => b === bytes[i]), 'export differs');
        await model.ensureDisplayMesh();
        check(JSON.stringify(before) === JSON.stringify(model.geometrySourceMap()), 'topology changed');
        const old = model.mesh.definitions[0].cir.structuralIdentity;
        await model.setSource(sources[0].replace('Diameter: 8mm', 'Diameter: 6mm'));
        check(model.displayMeshDeferred && old !== model.mesh.definitions[0].cir.structuralIdentity, 'stale field');
        const failed = await model.setSource('Model Invalid {');
        check(!failed.success, 'invalid edit succeeded');
        await model.ensureDisplayMesh();
        check(!model.displayMeshDeferred && model.mesh.definitions[0].indices.length > 0, 'last good proxy lost');
        console.log('depth, pick identity, edit invalidation and identical GLB bytes', bytes.length);
      }
      await model.dispose();
      const { model: bracket } = await cad.compile(sources[2]);
      const [{ bytes: bracketBytes }] = await bracket.exportArtifacts(['glb']);
      if (!field) bracketReference = bracketBytes;
      else {
        check(bracket.displayMeshDeferred && bracketBytes.length > 0 && bracketBytes.length === bracketReference.length
          && bracketBytes.every((b, i) => b === bracketReference[i]), 'trace export differs');
        console.log('identical bracket GLB bytes', bracketBytes.length);
      }
      await bracket.dispose();
      await cad.dispose();
    }
    // Draw adjacent batches on one device, alternating which layout runs first.
    // Keep scene replacement, parameter upload and a warmup frame out of the timer.
    for (const [index, pair] of pairs) {
      // Telos releases programs absent from the scene. Retain both and
      // switch visibility so every timed draw uses a resident pipeline.
      const show = key => host.setScene({ ...pair[key], fields: ['texture', 'uniform'].map(k => {
        const field = pair[k].fields[0];
        return { ...field, identity: { ...field.identity, occurrenceId: k }, visible: k === key };
      }) });
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('paired GPU validation timeout')), 10000);
        host.onFieldValidated = () => {
          if (host.scene.fields.length !== 2) return;
          clearTimeout(timeout);
          host.onFieldValidated = undefined;
          resolve();
        };
        show('texture');
        host.onFieldValidated();
      });
      fit(index, false);
      const times = { texture: [], uniform: [] };
      for (let n = 0; n < 16; n++) {
        for (const key of n % 2 ? ['uniform', 'texture'] : ['texture', 'uniform']) {
          show(key);
          await submit();
          const visible = host.scene.fields.filter(field => field.visible);
          check(visible.length === 1 && visible[0].artifact.shaderId ===
            pair[key].fields[0].artifact.shaderId, 'lost paired field ' + index);
          const start = performance.now();
          for (let i = 0; i < 20; i++) host.render();
          await device.queue.onSubmittedWorkDone();
          times[key].push((performance.now() - start) / 20);
        }
      }
      check(!errors.length, 'GPU error during paired draws');
      console.log('paired', index, JSON.stringify(times));
    }
    host.dispose();
  }, { sources, layout });
} finally {
  await browser?.close();
  server.close();
}
