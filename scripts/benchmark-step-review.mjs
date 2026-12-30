// Local production Helios, real file picker. Never send supplier geometry off the machine.
import { chromium } from 'playwright';
import { preview } from 'vite';
import { resolve, basename } from 'node:path';
import { mkdirSync } from 'node:fs';
const [source, run, limit = '600', focus] = process.argv.slice(2);
if (!source || !run || !/^[a-zA-Z0-9_-]+$/.test(run) || !(Number(limit) > 0))
  throw Error('Expected assembly.step, new run name and optional timeout seconds');
const folder = resolve('artifacts/local', run);
mkdirSync(folder);
const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'error'
});
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => {
    console.error(e.message.slice(0, 300));
    process.exitCode = 1;
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 240));
  });
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/local');
  await page.waitForFunction(() => document.querySelector('.status-ready')?.textContent === 'Ready', null, {
    timeout: 90000
  });
  const title = await page.locator('.workspace-identity small').innerText();
  const selection = page.getByRole('banner').locator('input[type=file]').first();
  const dialog = page.getByRole('dialog', { name: 'STEP inspection' });
  const shot = (label) => page.screenshot({ path: resolve(folder, label + '.png') });
  await page.evaluate(() => {
    window.longTasks = [];
    new PerformanceObserver((list) =>
      window.longTasks.push(...list.getEntries().map((e) => e.duration))
    ).observe({ type: 'longtask' });
  });
  const start = Date.now();
  await selection.setInputFiles(resolve(source));
  await dialog.waitFor();
  console.log(JSON.stringify({ name: basename(source), dialogMs: Date.now() - start }));
  let previous = -1,
    last = 0,
    first = false,
    complete = false;
  let earlyShot = false;
  let clicked = false;
  const activeSince = new Map();
  const activeRows = () => dialog.locator('.step-list [data-status=loading]').allInnerTexts();
  while (Date.now() - start < +limit * 1000) {
    const s = await dialog.evaluate((root) => {
      const c = root.querySelector('canvas');
      return {
        gaps: Number(c.dataset.unmeshedFaces ?? 0),
        stage: root.querySelector('[role=status] strong')?.innerText,
        outlines: Number(c.dataset.outlines ?? 0),
        visible: Number(c.dataset.instances ?? 0),
        active: root.querySelectorAll('[data-status=loading]').length,
        loading: root.querySelector('[data-status=loading]')?.innerText,
        stats: root.querySelector('[role=status] span')?.innerText,
        error: root.querySelector('[role=alert]')?.innerText,
        issues: root.querySelectorAll('[data-status=failed],[data-status=partial]').length
      };
    });
    const ms = Date.now() - start;
    const done = ['Review gaps', 'Solid preview ready'].includes(s.stage);
    if (
      s.error ||
      ms - last > 10000 ||
      done ||
      previous < 0 ||
      (!first && s.visible) ||
      (!previous && s.outlines)
    ) {
      console.log(JSON.stringify({ ms, ...s }));
      last = ms;
      if (s.error) {
        await shot('error');
        throw Error(s.error);
      }
      if (!previous && s.outlines) await shot('outline');
      if (!first && s.visible) {
        first = true;
        await shot('first');
      }
      previous = s.outlines;
    }
    if (ms >= 10000 && !earlyShot) {
      earlyShot = true;
      await shot('10s');
      console.log(JSON.stringify({ ms, ...s }));
    }
    // Opt-in click probe. Require a previously busy worker to remain busy
    // after the selected definition has actually arrived.
    if (focus && !clicked && s.active >= 2) {
      const active = await activeRows();
      for (const name of active) if (!activeSince.has(name)) activeSince.set(name, ms);
      const heavy = active.filter((name) => ms - activeSince.get(name) >= 1500);
      const request = dialog.locator('.step-list [data-status=waiting]').filter({ hasText: focus }).first();
      if (heavy.length && (await request.count())) {
        const row = await request.elementHandle();
        const name = await row.innerText();
        const startClick = Date.now();
        await row.click();
        await page.waitForFunction((el) => ['ready', 'partial', 'failed'].includes(el.dataset.status), row, {
          timeout: 90000
        });
        const elapsed = Date.now() - startClick;
        const remaining = await activeRows();
        const stillBusy = heavy.filter((n) => remaining.includes(n));
        const status = await row.getAttribute('data-status');
        console.log(JSON.stringify({ click: name, status, clickMs: elapsed, stillBusy }));
        clicked = stillBusy.length > 0 && status === 'ready';
        await shot('priority');
      }
    }
    if (process.env.HELIOS_STEP_LOAD_ALL === '1' && s.stage === 'Loading surfaces') {
      const load = dialog.getByRole('button', { name: 'Load all parts' });
      if (await load.isVisible()) {
        await load.click();
        console.log(JSON.stringify({ ms, action: 'load all' }));
      }
    }
    if (s.stage === 'View loaded') {
      console.log(JSON.stringify({ ms, ...s }));
      await shot('view');
      await dialog.getByRole('button', { name: 'Load all parts' }).click();
    }
    if (done) {
      complete = true;
      break;
    }
    await page.waitForTimeout(150);
  }
  await shot(complete ? 'finish' : 'progress');
  console.log(
    JSON.stringify(
      await page.evaluate(() => ({
        scheduling: JSON.parse(document.querySelector('.step-stage canvas').dataset.scheduling ?? 'null'),
        longTasks: window.longTasks.length,
        longestMs: Math.max(0, ...window.longTasks),
        counts: ['ready', 'failed', 'partial'].map((status) => [
          status,
          document.querySelectorAll('.step-list [data-status=' + status + ']').length
        ])
      }))
    )
  );
  // Inspect a partial definition after the timed run, without moving the camera during loading.
  const diagnose = process.env.HELIOS_STEP_DIAGNOSE;
  if (diagnose) {
    const row = dialog.locator('.step-list button').filter({ hasText: diagnose }).first();
    await row.click();
    console.log(JSON.stringify({ diagnostic: await dialog.locator('.step-card').innerText() }));
  }
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  if ((await page.locator('.workspace-identity small').innerText()) !== title)
    throw Error('Changed editor workspace');
  if (focus && !clicked) throw Error('No successful overlapping selection');
  if (!complete || !first) throw Error('Incomplete replay');
} finally {
  await browser?.close();
  server.httpServer.close();
}
