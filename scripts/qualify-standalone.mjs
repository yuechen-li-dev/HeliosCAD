import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createInterface } from 'node:readline';
import { unzipSync } from 'fflate';
import { chromium, expect } from '@playwright/test';
import { qualifyCurvedDrafts } from './qualify-standalone-curves.mjs';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2), paths = args.filter(arg => !arg.startsWith('--'));
if (paths.length > 1 || args.some(arg => arg.startsWith('--') && !['--graph', '--usage'].includes(arg)))
  throw Error('Usage: node scripts/qualify-standalone.mjs [archive] [--graph] [--usage]');
const archive = resolve(paths[0] ?? JSON.parse(await readFile(join(root, 'artifacts/local/standalone/latest.json'))).archive);
const working = join(root, 'artifacts/local/standalone', `Extracted smoke ${Date.now()}`);
const extracted = join(working, 'Extracted package'); await mkdir(extracted, { recursive: true });
if (archive.endsWith('.zip')) {
  for (const [name, bytes] of Object.entries(unzipSync(await readFile(archive)))) {
    const path = resolve(extracted, name); assert.ok(path.startsWith(extracted + '/').valueOf() || path.startsWith(extracted + '\\'));
    if (name.endsWith('/')) { await mkdir(path, { recursive: true }); continue; }
    await mkdir(resolve(path, '..'), { recursive: true }); await writeFile(path, bytes);
  }
} else assert.equal(spawnSync('tar', ['-xzf', archive, '-C', extracted]).status, 0);
const bundle = join(extracted, (await readdir(extracted)).find(name => name.startsWith('Helios-')));
const manifest = JSON.parse(await readFile(join(bundle, 'helios-bundle.json')));
for (const file of JSON.parse(await readFile(join(bundle, 'FILES.json')))) {
  const bytes = await readFile(join(bundle, file.name)); assert.equal(bytes.length, file.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256);
}
const executable = join(bundle, process.platform === 'win32' ? 'Helios.exe' : 'Helios');
const data = join(working, 'User data');
const port = Number(process.env.HELIOS_QUALIFY_PORT ?? 4287), address = `http://127.0.0.1:${port}`;
let child, browser, browserPage;
let output = '';
function launch() {
  child = spawn(executable, ['--no-browser', '--port', String(port), '--data-dir', data], {
    cwd: working, windowsHide: true,
    env: { ...process.env, PATH: process.platform === 'win32' ? `${process.env.SystemRoot}\\System32` : '/usr/bin:/bin',
      DOTNET_ROOT: join(working, 'no-dotnet-install'), DOTNET_MULTILEVEL_LOOKUP: '0',
      HELIOS_CONFIG_FILE: join(working, 'no-credentials.toml'), ASPNETCORE_ENVIRONMENT: 'Production' }
  });
  child.stdout.on('data', bytes => { output += bytes; }); child.stderr.on('data', bytes => { output += bytes; });
  return child;
}
async function waitReady() {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error(`Launcher exited ${child.exitCode}: ${output}`);
    try {
      const session = JSON.parse(await readFile(join(data, 'running.json')));
      if ((await fetch(address + '/health/ready')).ok) return session;
    } catch {}
    await delay(500);
  }
  throw Error(`Host readiness timed out: ${output}`);
}
async function exited(process) {
  for (let i = 0; i < 100; i++) { if (process.exitCode !== null) return process.exitCode; await delay(100); }
  throw Error('Host did not terminate after Quit');
}
async function runBrowserSuite(config, environment, extraArgs = []) {
  // Keep pumping host stdout/stderr while the suite runs. Blocking this parent
  // with spawnSync can fill the host's pipes during a long browser usage pass.
  const runner = spawn(process.execPath, [join(root, 'node_modules/@playwright/test/cli.js'), 'test', '--config', config, ...extraArgs], {
    cwd: root, stdio: 'inherit', windowsHide: true, env: { ...process.env, ...environment },
  });
  return await new Promise((resolve, reject) => { runner.once('error', reject); runner.once('exit', code => resolve(code)); });
}
async function qualifyImportedFinish(page) {
  const fixture = join(root, '../Aetheris/fixtures/Regression/InlineStep/production/imported-single-edge.firmament');
  const source = (await readFile(fixture, 'utf8')).replace(
    '../../../../testdata/step242/handcrafted/baseline/block-basic.step', 'block-basic.step');
  const asset = join(root, '../Aetheris/testdata/step242/handcrafted/baseline/block-basic.step');
  const input = page.getByRole('banner').locator('input[type=file]');
  const status = page.locator('.status-ready');

  async function open(name, text) {
    await input.setInputFiles([
      { name, mimeType: 'text/plain', buffer: Buffer.from(text) },
      { name: 'block-basic.step', mimeType: 'model/step', buffer: await readFile(asset) },
    ]);
    await expect(page.locator('.workspace-identity small')).toContainText(name, { timeout: 120_000 });
  }

  await open('refused-finish.firmament', source.replace('radius: 0.1mm', 'radius: 2mm'));
  await expect(status).toHaveText('Build failed', { timeout: 120_000 });
  const problems = page.getByRole('tab', { name: 'Problems', exact: true });
  if (!(await page.locator('.dock-errors').isVisible())) await problems.click();
  await expect(page.locator('.dock-errors')).toContainText('requested clearance');
  await open('qualified-finish.firmament', source);
  await expect(status).toHaveText('Ready', { timeout: 120_000 });
  console.log('The packaged browser runtime refuses an oversized imported fillet and builds the valid finish.');
}
async function stop(cookie) {
  // CSRF cookie accompanies the request token and authentication cookie.
  const tokenResponse = await fetch(address + '/api/auth/csrf', { headers: { Cookie: cookie } });
  const token = (await tokenResponse.json()).token;
  const csrfCookie = tokenResponse.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const response = await fetch(address + '/__helios/stop', { method: 'POST', headers: { Cookie: cookie + '; ' + csrfCookie, 'X-CSRF-TOKEN': token } });
  assert.equal(response.status, 204); assert.equal(await exited(child), 0);
}
try {
  launch(); let session = await waitReady();
  const exchange = address + '/__helios/exchange';
  assert.equal((await fetch(exchange + '/start', { method: 'POST' })).status, 401);
  assert.equal((await fetch(address + '/api/auth/me')).status, 401);
  assert.equal((await fetch(address + '/api/helios/author/status')).status, 401);
  assert.equal((await fetch(address + '/__helios/status', { headers: { Origin: 'https://untrusted.example' } })).status, 403);
  assert.equal((await fetch(address + '/__helios/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"token":"wrong"}' })).status, 401);
  const login = await fetch(address + '/__helios/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: session.Token }) });
  assert.equal(login.status, 204);
  let cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const user = await (await fetch(address + '/api/auth/me', { headers: { Cookie: cookie } })).json(); assert.equal(user.displayName, 'Local engineer');
  assert.equal((await fetch(address + '/api/auth/register', { method: 'POST' })).status, 403);
  assert.equal((await fetch(address + '/__helios/stop', { method: 'POST', headers: { Cookie: cookie } })).status, 400);
  assert.equal((await fetch(exchange + '/start', { method: 'POST', headers: { Cookie: cookie } })).status, 400);
  const desktop = await (await fetch(address + '/__helios/status')).json();
  assert.deepEqual(desktop.connectors.sort(), manifest.connectors.sort());
  if (desktop.connectors.includes('fusion')) {
    // Exercise the real packaged worker without launching a vendor application on CI.
    const csrf = await fetch(address + '/api/auth/csrf', { headers: { Cookie: cookie } });
    const headers = { Cookie: cookie + '; ' + csrf.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '),
      'X-CSRF-TOKEN': (await csrf.json()).token };
    const form = new FormData();
    form.append('parts', new Blob(['staging only']), 'part.SAT');
    const start = await fetch(exchange + '/start', { method: 'POST', headers, body: form });
    assert.equal(start.status, 200);
    const ticket = await start.json();
    assert.ok(ticket.request.endsWith('request.json'));
    const post = action => fetch(exchange + '/' + ticket.id + '/' + action, { method: 'POST', headers });
    assert.deepEqual(await (await post('check')).json(), { waiting: true });
    assert.equal((await post('cancel')).status, 204);
    assert.equal((await post('check')).status, 404);
    form.append('parts', new Blob(['staging only']), 'plane.x_t');
    assert.equal((await fetch(exchange + '/start', { method: 'POST', headers, body: form })).status, 400);
  }
  assert.equal((await fetch(address + '/aetheris-runtime/not-present.wasm')).status, 404);
  assert.equal((await fetch(address + '/api/not-present', { headers: { Cookie: cookie } })).status, 404);
  const knot = await fetch(address + '/branding/aetheris-knot.glb');
  assert.equal(knot.status, 200, 'The packaged host must serve the knot model, not trigger the fallback H.');
  assert.match(knot.headers.get('content-type'), /^model\/gltf-binary/);
  assert.equal(Buffer.from(await knot.arrayBuffer()).subarray(0, 4).toString(), 'glTF');
  const duplicate = spawn(executable, ['--no-browser', '--port', String(port), '--data-dir', data], { cwd: working, windowsHide: true, stdio: 'ignore' });
  assert.equal(await exited(duplicate), 0);
  console.log('Extracted host: startup, authentication, origin/CSRF guards, single-instance checks passed.');
  // Browser exercises the fragment/bootstrap-cookie path, compiler, viewport and real exports.
  browser = await chromium.launch(process.env.HELIOS_BROWSER_CHANNEL ? { channel: process.env.HELIOS_BROWSER_CHANNEL } : {});
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
  const page = browserPage = await context.newPage(); const errors = []; page.on('pageerror', error => { errors.push(String(error)); console.error('Browser error:', String(error)); });
  let aotLoads = 0;
  page.on('request', request => {
    if (/\/aetheris-runtime-aot\/_framework\/dotnet\.native\..*\.wasm$/.test(request.url())) aotLoads++;
  });
  page.on('console', message => {
    if (message.type() === 'error') {
      console.error('Browser console:', message.text());
      for (const arg of message.args()) void arg.evaluate(value => value instanceof Error ? ({ message: value.message, details: value.details }) : null).then(value => { if (value) console.error('Error details:', value); }).catch(() => {});
    }
  });
  await page.goto(address + '/__helios/start#' + session.Token);
  await expect(page.getByRole('button', { name: 'New part', exact: false })).toBeVisible({ timeout: 30_000 });
  assert.equal(new URL(page.url()).hash, '');
  await expect(page.getByRole('button', { name: 'Quit Helios', exact: true })).toBeVisible();
  await page.goto(address + '/local');
  await expect.poll(() => page.locator('.status-ready').innerText(), { timeout: 180_000 }).toMatch(/Ready|Worker failed/);
  assert.match(await page.locator('.status-ready').innerText(), /Ready/);
  await expect(page.locator('.viewport-canvas canvas')).toBeVisible();
  assert.ok(aotLoads > 0, 'The packaged geometry worker must actually load the AOT native runtime.');
  console.log('Production gallery, editor, CAD runtime and viewport loaded.');
  const usageQualification = process.argv.includes('--usage');
  const curvedDrafts = usageQualification ? 128 : 4;
  const editorLoads = aotLoads;
  await qualifyCurvedDrafts(page, curvedDrafts);
  assert.ok(aotLoads > editorLoads, 'The curved draft worker must load the AOT native runtime.');
  await page.getByRole('banner').locator('input[type=file]').setInputFiles(join(root, 'fixtures/author-local/part.firmament'));
  await expect(page.locator('.workspace-identity small')).toContainText('part.firmament');
  await expect(page.locator('.workspace-identity strong')).toHaveText('AgentWitness');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('button', { name: 'Export ▾', exact: true }).click();
  const downloadEvent = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download selected format', exact: true }).click();
  const download = await downloadEvent; const stepPath = join(working, 'box.step'); await download.saveAs(stepPath);
  const step = await readFile(stepPath, 'utf8');
  const points = [...step.matchAll(/CARTESIAN_POINT\([^,]*,\(([-+\d.E]+),([-+\d.E]+),([-+\d.E]+)\)\)/gi)].map(match => match.slice(1).map(value => Number(value) || 0));
  assert.deepEqual([0, 1, 2].map(axis => [Math.min(...points.map(point => point[axis])), Math.max(...points.map(point => point[axis]))]), [[-10, 10], [-7.5, 7.5], [0, 8]]);
  assert.equal((step.match(/ADVANCED_FACE\(/g) ?? []).length, 6);
  console.log('STEP export matches independent nominal bounds and topology.');
  await page.getByRole('button', { name: 'Export ▾', exact: true }).click();
  await page.getByRole('dialog', { name: 'Export formats' }).getByLabel(/GLB|glTF/i).check();
  await page.getByRole('dialog', { name: 'Export formats' }).getByLabel(/PDF/i).check();
  // A cold drawing export shares the batch with STEP and GLB. On hosted Windows
  // runners it can outlast Playwright's interactive 30-second default.
  const packageExportStarted = performance.now();
  const packageDownload = page.waitForEvent('download', { timeout: 120_000 });
  await page.getByRole('button', { name: /Download ZIP/ }).click();
  const exportArchive = join(working, 'exports.zip'); await (await packageDownload).saveAs(exportArchive);
  console.log(`Combined STEP/GLB/PDF export downloaded in ${Math.round(performance.now() - packageExportStarted)} ms.`);
  const exports = unzipSync(await readFile(exportArchive));
  const pdf = Object.entries(exports).find(([name]) => name.endsWith('.pdf'));
  const glb = Object.entries(exports).find(([name]) => name.endsWith('.glb'));
  assert.ok(pdf && glb); assert.equal(Buffer.from(pdf[1]).subarray(0, 4).toString(), '%PDF'); assert.equal(Buffer.from(glb[1]).subarray(0, 4).toString(), 'glTF');
  await page.getByRole('banner').locator('input[type=file]').setInputFiles(stepPath);
  // STEP is classified in a fresh worker before the workspace switches.
  // Include its cold WASM startup in the import deadline.
  await expect(page.locator('.workspace-identity strong')).toHaveText('box', { timeout: 120_000 });
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await qualifyImportedFinish(page);
  await page.getByRole('banner').locator('input[type=file]').setInputFiles(join(root, 'fixtures/author-local/part.firmament'));
  await expect(page.locator('.workspace-identity small')).toContainText('part.firmament');
  await expect(page.locator('.workspace-identity strong')).toHaveText('AgentWitness');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  console.log('GLB/PDF export and STEP reopening passed.');
  await page.getByRole('tab', { name: 'AI Author', exact: true }).click();
  await expect(page.getByLabel('AI connection')).toBeVisible();
  await page.getByRole('tab', { name: 'Version Control', exact: true }).click();
  await page.getByRole('button', { name: 'Save checkpoint', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restore Manual checkpoint', exact: true })).toBeVisible();
  await page.screenshot({ path: join(working, 'workspace.png') });
  const apiCsrf = await context.request.get(address + '/api/auth/csrf'); const csrfToken = (await apiCsrf.json()).token;
  const pairing = await context.request.post(address + '/api/helios/author/local/pair', { headers: { 'X-CSRF-TOKEN': csrfToken }, data: { provider: 'claude-desktop' } });
  assert.equal(pairing.status(), 200); const pair = await pairing.json();
  const config = pair.configuration.mcpServers.helios;
  assert.equal(resolve(config.command), resolve(executable));
  const bridge = spawn(config.command, config.args, { cwd: working, windowsHide: true, env: {
    ...process.env, ...config.env, DOTNET_ROOT: join(working, 'no-dotnet-install'), DOTNET_MULTILEVEL_LOOKUP: '0'
  } });
  const pending = new Map(); let sequence = 0;
  bridge.stderr.resume();
  const lines = createInterface({ input: bridge.stdout });
  lines.on('line', line => {
    const message = JSON.parse(line); const resolve = pending.get(message.id);
    if (resolve) { pending.delete(message.id); resolve(message); }
  });
  async function bridgeCall(method, params = {}) {
    const id = ++sequence;
    let timer;
    const response = new Promise((resolve, reject) => {
      pending.set(id, resolve);
      timer = setTimeout(() => {
        pending.delete(id);
        reject(Error(`Packaged stdio bridge timed out waiting for ${method}`));
      }, 60_000);
    });
    bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    try { const message = await response; assert.equal(message.error, undefined); return message.result; }
    finally { clearTimeout(timer); }
  }
  try {
    const initialized = await bridgeCall('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'packaged-stdio', version: '1' } });
    assert.ok(initialized.capabilities.tools);
    bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    assert.ok((await bridgeCall('tools/list')).tools.some(tool => tool.name === 'task_context'));
  } finally {
    bridge.stdin.end();
    try { assert.equal(await exited(bridge), 0); }
    finally { lines.close(); if (bridge.exitCode === null) bridge.kill(); }
  }
  const mcp = async (method, params = {}) => fetch(address + '/api/helios/author/local/mcp', { method: 'POST', headers: {
    Authorization: 'Bearer ' + pair.token, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18'
  }, body: JSON.stringify({ jsonrpc: '2.0', id: method === 'initialize' ? 1 : 2, method, params }) });
  const initialize = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'standalone-smoke', version: '1' } });
  assert.equal(initialize.status, 200); await initialize.text();
  const tools = await mcp('tools/list'); assert.equal(tools.status, 200); assert.match(await tools.text(), /task_context/);
  const revoked = await context.request.post(address + '/api/helios/author/local/unpair', { headers: { 'X-CSRF-TOKEN': csrfToken }, data: { token: pair.token } });
  assert.equal(revoked.status(), 204); assert.equal((await mcp('tools/list')).status, 401);
  console.log('Packaged MCP bridge accepts scoped native credentials and rejects revoked pairings.');
  const project = await context.request.post(address + '/api/projects', { headers: { 'X-CSRF-TOKEN': csrfToken }, data: { appId: 'helios', name: 'Packaged restart witness', source: await readFile(join(root, 'fixtures/author-local/part.firmament'), 'utf8') } });
  assert.equal(project.status(), 201);
  const projectId = (await project.json()).id;
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Quit Helios', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Helios stopped', exact: true })).toBeVisible();
  assert.equal(await exited(child), 0);
  await assert.rejects(() => fetch(address + '/health/live'));
  launch(); session = await waitReady();
  await page.goto(address + '/__helios/start#' + session.Token);
  // Host readiness precedes the browser's session exchange and gallery navigation.
  await expect(page.getByRole('button', { name: 'New part', exact: false })).toBeVisible({ timeout: 30_000 });
  const projects = await context.request.get(address + '/api/projects'); assert.ok((await projects.json()).some(project => project.id === projectId));
  await page.goto(address + '/local'); await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('tab', { name: 'Version Control', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restore Manual checkpoint', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Restore Manual checkpoint', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restore Restored Manual checkpoint', exact: true })).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  assert.deepEqual(errors, []);
  const graphQualification = process.argv.includes('--graph');
  if (graphQualification) {
    // Exercise the extracted production bundle, with the ordinary launch cookie,
    // through the same graph-only workflows used during UI development.
    const result = await runBrowserSuite('playwright.graph.config.ts', {
      HELIOS_GRAPH_BASE_URL: address, HELIOS_GRAPH_LAUNCH_URL: address + '/__helios/start#' + session.Token });
    assert.equal(result, 0, 'Packaged graph authoring qualification failed.');
  }
  if (usageQualification) {
    const state = join(working, 'browser-state.json');
    await context.storageState({ path: state });
    const result = await runBrowserSuite('playwright.release.config.ts', {
      HELIOS_RELEASE_BASE_URL: address, HELIOS_RELEASE_STORAGE_STATE: state, HELIOS_RELEASE_RESULTS: join(working, 'usage-tests') });
    assert.equal(result, 0, 'Extracted production usage qualification failed.');
  }
  const cookies = await context.cookies(); cookie = cookies.map(value => `${value.name}=${value.value}`).join('; ');
  await stop(cookie);
  const log = await readFile(join(data, 'logs/helios.log'), 'utf8'); assert.ok(!log.includes(session.Token));
  await writeFile(join(working, 'QUALIFICATION.json'), JSON.stringify({ verdict: 'passed', archive: basename(archive), manifest,
    browser: browser.version(), checks: ['inventory', 'self-contained startup', 'authentication and CSRF', 'loopback origin guard', 'packaged glTF knot', 'single host',
      'production AOT native worker load/build', `${curvedDrafts} fresh curved AOT draft traces`, 'STEP bounds/topology/reopening',
      'imported fillet acceptance and clearance refusal', 'GLB/PDF export', 'local projects restart', 'browser checkpoint restart/restore',
      'AI settings', 'Quit and process exit', ...(graphQualification ? ['graph-only part authoring and recovery'] : []),
      ...(usageQualification ? ['production learning, language, graph, draft, gallery, imported PMI and project usage suite'] : [])], errors }, null, 2));
  await writeFile(join(root, 'artifacts/local/standalone/qualified.json'), JSON.stringify({ working, archive }, null, 2));
  console.log(`Standalone qualification passed: ${working}`);
} finally {
  if (browserPage && !browserPage.isClosed()) {
    await browserPage.screenshot({ path: join(working, 'last-page.png') }).catch(() => {});
    await writeFile(join(working, 'last-page.txt'), await browserPage.locator('body').innerText().catch(() => 'Page unavailable'));
  }
  await browser?.close();
  if (child && child.exitCode === null) { child.kill(); await exited(child).catch(() => {}); }
  await writeFile(join(working, 'host-output.log'), output);
}
