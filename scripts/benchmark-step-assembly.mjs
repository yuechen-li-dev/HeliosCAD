// Run after Aetheris scripts/large-assembly/step.cs. Packet replay only, no editor or WASM compile.
import { chromium } from 'playwright';
import { serveSdk } from './benchmark-server.mjs';
import { resolve } from 'node:path';
import { statSync } from 'node:fs';

const [name, seconds = '10', flag] = process.argv.slice(2);
const partial = flag === '--partial';
if (
  !name ||
  !/^[A-Za-z0-9_-]+$/.test(name) ||
  !Number.isSafeInteger(+seconds) ||
  +seconds < 1 ||
  (flag && !partial)
)
  throw Error('Expected run name, positive orbit seconds and optionally --partial');
const root = resolve('../Aetheris/artifacts/local/large-assembly', name);
const packet = resolve(root, partial ? 'partial.ndjson' : 'packet.ndjson');
const bytes = statSync(packet).size;
const server = await serveSdk('runtime-aot', packet);
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  const result = await page.evaluate(
    async ({ seconds, partial }) => {
      const { TelosHost, fromDisplayMesh } = await import('/telos/index.js');
      const now = () => performance.now();
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      document.body.style.margin = '0';
      const canvas = document.body.appendChild(document.createElement('canvas'));
      canvas.style.cssText = 'width:1280px;height:720px';
      const errors = [];
      const host = await TelosHost.create(canvas, (message) => errors.push(message));
      host.resize(1280, 720, 1);
      const camera = host.camera;
      const queue = host.owner.device.queue;
      const info = host.owner.adapter.info;
      const start = now();
      // Parse each definition independently. The whole printer exceeds the JS string limit.
      const response = await fetch('/packet.ndjson');
      if (!response.ok) throw Error(response.statusText);
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let model,
        chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const parts = value.split('\n');
        chunks.push(parts[0]);
        for (let i = 1; i < parts.length; i++) {
          const row = JSON.parse(chunks.join(''));
          if (!model) model = row;
          else model.definitions.push(row);
          chunks = [parts[i]];
        }
      }
      if (chunks.join('')) throw Error('Incomplete packet');
      const loaded = now();
      const scene = fromDisplayMesh(model);
      const adapted = now();
      const solids = new Map(
        model.occurrences.filter((o) => o.definitionId != null).map((o) => [o.id, o.definitionId])
      );
      const ranges = new Map(
        model.definitions.map((d) => [
          d.id,
          new Set(d.ranges.filter((r) => r.triangleCount).map((r) => r.faceId))
        ])
      );
      const byId = new Map(model.definitions.map((d) => [d.id, d]));
      let placedGaps = 0,
        triangles = 0;
      const costs = new Map();
      for (const id of solids.values()) {
        const d = byId.get(id);
        placedGaps += d.ranges.length - ranges.get(id).size;
        triangles += d.indices.length / 3;
        costs.set(id, (costs.get(id) ?? 0) + d.indices.length / 3);
      }
      const gaps = model.definitions.reduce((n, d) => n + d.ranges.length - ranges.get(d.id).size, 0);
      if ((!partial && gaps) || !solids.size || scene.meshes.length !== solids.size)
        throw Error('Incomplete display scene');
      if (partial) {
        const warning = document.body.appendChild(document.createElement('strong'));
        warning.style.cssText =
          'position:absolute;top:12px;left:12px;padding:8px;background:#ffe092;font:16px sans-serif';
        warning.textContent = 'Partial STEP preview · ' + gaps + ' missing definition faces';
      }
      const setup = now();
      host.setScene(scene);
      camera.orient([4, 6, 4], [0, 0, 1]);
      host.fit();
      camera.update();
      host.render();
      await queue.onSubmittedWorkDone();
      const ready = now();
      const metrics = { ...host.metrics };
      if (metrics.instances !== solids.size || metrics.culled || !metrics.draws)
        throw Error(JSON.stringify(metrics));
      const picks = [],
        hits = [],
        intervals = [],
        selected = new Set();
      for (let y = 60; y < 720; y += 30)
        for (let x = 160; x < 1120; x += 30) {
          const t = now();
          const hit = host.picker.pick([x, y], 'face');
          picks.push(now() - t);
          if (!hit) continue;
          hits.push(picks.at(-1));
          if (!ranges.get(solids.get(hit.occurrenceId))?.has(hit.faceId))
            throw Error('Unknown pick ' + JSON.stringify(hit).slice(0, 200));
          selected.add(hit.occurrenceId);
        }
      if (!selected.size) throw Error('No pick hits');
      const begin = await frame();
      // Wait for completion each frame. RAF alone can run ahead of a saturated GPU.
      let last = begin;
      while (last - begin < seconds * 1000) {
        const next = await frame();
        intervals.push(next - last);
        camera.orbit(
          (2 * Math.PI * (Math.min(next - begin, seconds * 1000) - (last - begin))) / (seconds * 1000),
          0
        );
        host.render();
        await queue.onSubmittedWorkDone();
        last = next;
      }
      await queue.onSubmittedWorkDone();
      const orbitSeconds = (now() - begin) / 1000;
      const completedFps = intervals.length / orbitSeconds;
      if (host.metrics.frames < metrics.frames + intervals.length) throw Error('Renderer stopped');
      if (errors.length) throw Error(errors.join(' '));
      function stats(samples) {
        const sorted = [...samples].sort((a, b) => a - b);
        const q = (p) => sorted[Math.ceil(sorted.length * p) - 1];
        return { n: samples.length, median: q(0.5), p95: q(0.95), max: q(1) };
      }
      return {
        vendor: info.vendor,
        architecture: info.architecture,
        software: info.isFallbackAdapter,
        readJsonMs: loaded - start,
        adaptMs: adapted - loaded,
        submitAndWaitMs: ready - setup,
        metrics,
        gaps,
        placedGaps,
        triangles,
        largestByPlacedTriangles: [...costs].sort((a, b) => b[1] - a[1]).slice(0, 6),
        orbitSeconds,
        completedFps,
        pickedOccurrences: selected.size,
        pickMs: stats(picks),
        hitMs: stats(hits),
        frameMs: stats(intervals)
      };
    },
    { seconds: +seconds, partial }
  );
  console.log(JSON.stringify({ name, partial, bytes, ...result }));
  await page.screenshot({ path: resolve(root, partial ? 'partial.png' : 'view.png') });
  if (partial && !process.exitCode) process.exitCode = 3;
} finally {
  await browser?.close();
  server.close();
}
