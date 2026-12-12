import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { clickWorld, worldPixel } from './clickWorld';

const adapter = 'fixtures/production-usage/sensor-adapter.firmament';
const bracket = 'fixtures/showcase/basic-bracket/bracket.firmament';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const author = (page: Page) => page.getByRole('tab', { name: 'AI Author', exact: true }).click();
const ready = (page: Page) => expect(page.locator('.status-ready')).toHaveText('Ready');
async function open(page: Page, file: string) {
  await page.getByRole('banner').locator('input[type=file]').setInputFiles(file);
  await expect(page.locator('.workspace-identity small')).toContainText(file.split('/').at(-1)!);
  await ready(page);
}

// Exercise the tools advertised by the actual standalone host, with no provider credentials.
async function connect(page: Page) {
  await author(page);
  await page.getByLabel('AI connection').selectOption('claude-code');
  await page.getByText('AI connection settings', { exact: true }).click();
  await button(page, 'Prepare desktop connection').click();
  await page.getByText('Desktop MCP configuration', { exact: true }).click();
  const config = JSON.parse(await page.locator('.desktop-agent-connection pre').innerText()).mcpServers.helios;
  await page.getByText('Desktop MCP configuration', { exact: true }).click();
  await page.getByText('Review the diff first').click();
  let sequence = 0;
  async function rpc(method: string, params = {}) {
    const response = await fetch(config.url, { method: 'POST', headers: { ...config.headers,
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++sequence, method, params }), signal: AbortSignal.timeout(60_000) });
    expect(response.status).toBe(200);
    const body = await response.text();
    const message = JSON.parse(body.startsWith('{') ? body : body.split('\n').filter(line => line.startsWith('data:')).at(-1)!.slice(5));
    expect(message.error).toBeUndefined();
    return message.result;
  }
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Helios review test', version: '1' } });
  const names = (await rpc('tools/list')).tools.map((tool: { name: string }) => tool.name);
  expect(names).toEqual(expect.arrayContaining(['task_context', 'schema', 'describe_construct', 'measure', 'export_review']));
  await expect(page.locator('.desktop-agent-presence')).toContainText('connected ✓');
  async function tool(name: string, args = {}) {
    const response = await rpc('tools/call', { name, arguments: args });
    const text = response.content[0].text;
    expect(response.isError, text.slice(0, 400)).not.toBe(true);
    const result = JSON.parse(text);
    expect(result.ok, result.error).toBe(true);
    return result.result;
  }
  async function start(intent: string) {
    await page.getByLabel('Engineering intent').fill(intent);
    await button(page, 'Start desktop task').click();
    await expect(page.locator('.author-task-status')).toContainText('Waiting for');
    return (await tool('task_context')).project.root;
  }
  const measure = (feature: string) => tool('measure', { request: JSON.stringify({ mode: 'hole', feature }) });
  return { start, tool, measure };
}

test.beforeEach(async ({ page }) => { await page.goto('/local'); await ready(page); });

test('manual drawing export distinguishes nominal geometry from reference views', async ({ page }, info) => {
  await open(page, adapter);
  await button(page, 'Export ▾').click();
  const dialog = page.getByRole('dialog', { name: 'Export formats' });
  await dialog.getByRole('checkbox', { name: /STEP AP242/ }).uncheck();
  await dialog.getByRole('checkbox', { name: /SVG drawing/ }).check();
  async function download(name: string) {
    const event = page.waitForEvent('download');
    await button(page, 'Download selected format').click();
    const path = info.outputPath(name);
    await (await event).saveAs(path);
    return readFile(path, 'utf8');
  }
  expect(await download('adapter.svg')).toContain('DEPTH 6.5 FROM TOP');
  const status = page.locator('.export-picker [role=status]');
  await expect(status).toContainText('Nominal dimensions complete · 5 holes');
  await status.getByText('What needs review').click();
  await expect(status).toContainText('Material is unspecified.');
  await button(page, 'Dismiss').click();
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({
    name: 'bevel.firmament', mimeType: 'text/plain',
    buffer: Buffer.from('Model Bevel { units: mm Box Stock { size: [40mm, 30mm, 8mm] } Modify Stock { EdgeFinish<Chamfer> rim { face: +Z; target: Boundary; distance: 1mm } } }'),
  });
  await expect(page.locator('.workspace-identity small')).toContainText('bevel.firmament');
  await ready(page);
  await button(page, 'Export ▾').click();
  expect(await download('reference.svg')).toContain('REFERENCE ONLY');
  await expect(status).toContainText('Reference only · Incomplete dimensions');
  await expect(status).not.toContainText('Nominal dimensions complete');
});

test('review follows the exact adapter candidate through apply, undo, discard and file replacement', async ({ page }, info) => {
  await open(page, adapter);
  const { start, tool, measure } = await connect(page);
  const path = await start('Lengthen the adapter to 116 mm and check its mounting holes.');
  const edit = (before: string, after: string) => tool('edit_file', { path, before, after });
  expect((await tool('read_file', { path })).source).toContain('Static length: Length = 100mm');
  const schema = await tool('schema');
  expect(schema.measurement.modes).toContain('hole');
  for (const name of [...schema.languageExamples, 'Box']) expect((await tool('describe_construct', { name })).name).toBe(name);
  const original = await tool('build');
  expect(original.parameters.map((p: { name: string }) => p.name)).toEqual(['length', 'width', 'inset', 'xPitch', 'yPitch']);
  expect((await measure('mounts_NE')).centerMm).toEqual([38, 20]);
  expect(original.parameters[3]).toMatchObject({ expression: 'length / 2 - inset', kind: 'expression' });
  expect(original.parameters[0].usedBy).toContain('xPitch');
  await edit('center: Point2(6mm, 3mm); diameter: 22mm; end', 'center: Point2(-6mm, 3mm); diameter: 22mm; end');
  const mirrored = await tool('build');
  expect(mirrored.accepted).toBe(false);
  expect(JSON.stringify(mirrored.diagnostics)).toContain('sensor.Center');
  await edit('Point2(-6mm, 3mm)', 'Point2(6mm, 3mm)');
  await edit('100mm', '116mm');
  expect((await tool('build')).accepted).toBe(false);
  await edit('69014.88208', '81302.88208');
  expect((await tool('build')).accepted).toBe(true);
  expect(await measure('hole:plate.mounts_NE')).toMatchObject({ centerMm: [46, 20], entryMm: [46, 20, 12], exitMm: [46, 20, 0],
    diameterMm: 6.6, depthMm: 12, counterboreDepthMm: 6.5, counterboreDiameterMm: 11 });
  const download = button(page, 'Download draft review package');
  const exportDraft = async () => {
    await tool('engineering__prepare_review', { plan: { Title: 'Adapter review', Evidence: [], OpenIssues: ['Check annotation coverage.'] } });
    const result = await tool('export_review', { formats: '["step","pdf","svg","pptx"]' });
    await tool('finish_task', { summary: 'Checked plate.' });
    await expect(download).toBeVisible();
    return result;
  };
  const draft = await exportDraft();
  await expect(page.locator('.author-review')).toContainText('Pending candidate');
  const event = page.waitForEvent('download');
  await download.click();
  const zip = await event;
  expect(zip.suggestedFilename()).toBe(draft.fileName);
  expect(draft.fileName).toBe('sensor-adapter-' + draft.revision + '-review.zip');
  const archive = info.outputPath('adapter-review.zip');
  await zip.saveAs(archive);
  const files = unzipSync(await readFile(archive));
  expect(strFromU8(files['source/' + path])).toContain('116mm');
  const manifest = JSON.parse(strFromU8(files['review.json']));
  expect(draft.drawing).toMatchObject({ family: 'MachinedPlate', nominalGeometryComplete: true, scheduledHoles: 5,
    sheetCount: 1, dimensionalTolerancesComplete: false, processCapabilityVerified: false });
  expect(manifest).toMatchObject({ root: path, approved: false, drawing: draft.drawing });
  await expect(page.locator('.author-review')).toContainText('Nominal dimensions complete · 5 holes');
  const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  expect(hash(files['source/' + path])).toBe(manifest.documentHashes[path]);
  const bundle = files['exports/' + manifest.exports[0].name];
  expect(hash(bundle)).toBe(manifest.exports[0].sha256);
  const parts = unzipSync(bundle);
  expect(Object.keys(parts)).toEqual(expect.arrayContaining(['sensor-adapter.step', 'sensor-adapter.pdf', 'sensor-adapter.svg', 'sensor-adapter.pptx']));
  const svg = strFromU8(parts['sensor-adapter.svg']);
  expect(svg).toContain('4X Ø6.6');
  expect(svg).toContain('DEPTH 6.5 FROM TOP');
  const slide = strFromU8(unzipSync(parts['sensor-adapter.pptx'])['ppt/slides/slide1.xml']);
  expect(slide).toContain('HOLE COORDINATES (mm)');
  expect(slide).toContain('DEPTH 6.5 FROM TOP');
  await writeFile(info.outputPath('adapter.step'), parts['sensor-adapter.step']);
  await button(page, 'Apply candidate').click();
  await expect(page.locator('.author-review')).toContainText('Current source');
  await button(page, 'Undo AI changes').click();
  await expect(page.getByText('AI changes undone.')).toBeVisible();
  await expect(download).toHaveCount(0);
  await start('Prepare an alternative length.');
  await edit('100mm', '116mm');
  await edit('69014.88208', '81302.88208');
  await tool('build');
  await exportDraft();
  await button(page, 'Discard candidate').click();
  await expect(download).toHaveCount(0);
  await start('Export the original plate.');
  await tool('build');
  expect((await exportDraft()).revision).not.toBe(draft.revision);
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: path, mimeType: 'text/plain',
    buffer: Buffer.from((await readFile(adapter, 'utf8')) + '\n// new revision\n') });
  await author(page);
  await expect(download).toHaveCount(0);
  await start('Review new revision.');
  await tool('build');
  await exportDraft();
  await button(page, 'Disconnect desktop').click();
  await open(page, bracket);
  await author(page);
  await expect(download).toHaveCount(0);
});

test('placement intent uses both edges of a parameterized box', async ({ page }) => {
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({
    name: 'plate.firmament', mimeType: 'text/plain',
    buffer: Buffer.from(`Model Mount {
      units: mm
      Static length: Length = 60mm
      Static width: Length = 40mm
      Box stock { size: [length, width, 8mm] }
    }`),
  });
  await expect(page.locator('.workspace-identity small')).toContainText('plate.firmament');
  await ready(page);
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await button(page, 'Top').click();
  await clickWorld(page, [0, 0, 4]);
  await button(page, 'Add hole on selected face').click();
  const form = page.locator('.authoring-panel');
  await form.getByLabel('X placement').selectOption('low', { timeout: 10_000 });
  await form.getByLabel('Offset X', { exact: true }).fill('10');
  await form.getByLabel('Y placement').selectOption('high');
  await form.getByLabel('Offset Y', { exact: true }).fill('8');
  await form.getByLabel('Check center and diameter on rebuild').check();
  await expect(form.getByRole('status')).toContainText('Preview ready');
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(form).toBeHidden();
  await ready(page);
  const { start, tool, measure } = await connect(page);
  const path = await start('Test the offsets after changing both dimensions.');
  await tool('edit_file', { path, before: '60mm', after: '70mm' });
  await tool('edit_file', { path, before: '40mm', after: '46mm' });
  expect((await tool('build')).accepted).toBe(true);
  expect((await measure('Hole')).centerMm).toEqual([-25, 15]);
});

async function pickUpright(page: Page) {
  await open(page, bracket);
  const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();
  await tab('Graph');
  await tab('Inspector');
  const resize = async (name: string, value: string) => {
    const input = page.getByLabel('Parameter ' + name, { exact: true }).locator('input').first();
    // Committing a feature selects its new graph node and returns the inspector
    // to Selection. Reopen Parameters once that selection has settled.
    await expect(async () => {
      if (!await input.isVisible()) await page.getByText('Parameters', { exact: false }).first().click({ timeout: 1500 });
      await expect(input).toBeEditable({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await input.fill(value);
    await input.press('Enter');
    await expect(input).toHaveValue(value);
    await ready(page);
  };
  await resize('uprightHeight', '52');
  await button(page, 'Fit').click();
  await clickWorld(page, [3, -10, 38]);
  await button(page, 'Add hole on selected face').click();
  return resize;
}

for (const [mode, title, expression, worldY] of [
  ['center', 'centered', 'width / 2', -13],
  ['high', 'offset', 'width - 5mm', -5],
  ['absolute', 'absolute', '10mm', -16],
] as const) test('placement intent on a widened upright: ' + title, async ({ page }, info) => {
  const resize = await pickUpright(page);
  const form = page.locator('.authoring-panel');
  const rule = form.getByLabel('X placement');
  await expect(rule).toBeVisible({ timeout: 20_000 });
  await rule.selectOption(mode);
  const x = form.getByLabel('Center X', { exact: true });
  if (mode === 'center') {
    await expect(x).toBeDisabled();
    const y = form.getByLabel('Center Y', { exact: true });
    await y.fill('35');
    await expect(form.getByRole('status')).toContainText('Preview ready');
    await page.mouse.move(...await worldPixel(page, [3, -10, 38]));
    await page.mouse.down();
    await page.mouse.move(...await worldPixel(page, [3, -6, 32]), { steps: 10 });
    await page.mouse.up();
    await expect(y).not.toHaveValue('35');
    await expect(x).toHaveValue('10');
  } else if (mode === 'high') {
    const offset = form.getByLabel('Offset X', { exact: true });
    await offset.fill('0');
    await expect(form.getByRole('alert')).toContainText('positive offset');
    await offset.fill('5');
  } else await x.fill('10');
  await form.getByLabel('Center Y', { exact: true }).fill('35');
  await form.getByLabel('Check center and diameter on rebuild').check();
  await form.getByLabel('Check tolerance').fill('0');
  const apply = form.getByRole('button', { name: 'Apply', exact: true });
  await expect(apply).toBeDisabled();
  await form.getByLabel('Check tolerance').fill('0.001');
  await expect(apply).toBeEnabled({ timeout: 20_000 });
  await page.screenshot({ path: info.outputPath(title + '.png') });
  await apply.click();
  await expect(apply).toBeHidden();
  await ready(page);
  await resize('width', '26');
  const download = page.waitForEvent('download');
  await button(page, 'Save source').click();
  const source = await readFile(await (await download).path(), 'utf8');
  expect(source.split('Point2(' + expression + ', 35mm)')).toHaveLength(3);
  expect(source).toContain('Assert.Near Hole Hole');
  await writeFile(info.outputPath(title + '.firmament'), source);
  await page.screenshot({ path: info.outputPath(title + '-resized.png') });
  const { start, tool, measure } = await connect(page);
  await start('Measure the widened upright.');
  expect((await tool('build')).accepted).toBe(true);
  expect((await measure('Hole')).entryMm).toEqual([3, worldY, 38]);
});

test('upright hole follows width after a real face pick and a checked agent correction', async ({ page }, info) => {
  const resize = await pickUpright(page);
  const x = page.getByLabel('Center X', { exact: true });
  await x.fill('1');
  const apply = page.locator('.authoring-panel').getByRole('button', { name: 'Apply', exact: true });
  await expect(apply).toBeDisabled();
  await x.fill('10');
  await page.getByLabel('Center Y', { exact: true }).fill('35');
  await apply.click();
  await expect(apply).toBeHidden();
  await expect(page.locator('.viewport-caption')).toContainText('Compiled geometry');
  await ready(page);
  await resize('width', '26');
  const save = async () => {
    const event = page.waitForEvent('download');
    await button(page, 'Save source').click();
    return readFile(await (await event).path(), 'utf8');
  };
  const before = await save();
  const { start, tool, measure } = await connect(page);
  const path = await start('Keep the upright hole centred after widening.');
  const edit = (before: string, after: string) => tool('edit_file', { path, before, after });
  expect((await tool('build')).accepted).toBe(true);
  expect((await measure('Hole')).entryMm).toEqual([3, -16, 38]);
  await edit('  Modify bracket {', '  Assert.Near Hole Hole { center: Point2(13mm, 35mm); depth: 3mm; tolerance: 0.001mm }\n  Modify bracket {');
  const drift = await tool('build');
  expect(drift.accepted).toBe(false);
  expect(JSON.stringify(drift.diagnostics)).toContain('Hole.Center');
  await edit('Point2(10mm, 35mm)', 'Point2(width / 2, 35mm)');
  expect((await tool('build')).accepted).toBe(true);
  expect(await measure('Hole')).toMatchObject({ entryMm: [3, -13, 38], exitMm: [0, -13, 38], diameterMm: 6, depthMm: 3 });
  await tool('engineering__prepare_review', { plan: { Title: 'Upright', Evidence: [], OpenIssues: [] } });
  const drawing = await tool('export_review', { formats: '["step","pdf","svg","pptx"]' });
  expect(drawing.drawing).toMatchObject({ family: 'AngleStock', nominalGeometryComplete: true, scheduledHoles: 1 });
  await tool('finish_task', { summary: 'Centred the hole.' });
  const event = page.waitForEvent('download');
  await button(page, 'Download draft review package').click();
  const archive = info.outputPath('bracket-review.zip');
  await (await event).saveAs(archive);
  const contents = unzipSync(await readFile(archive));
  const manifest = JSON.parse(strFromU8(contents['review.json']));
  expect(manifest.drawing).toEqual(drawing.drawing);
  const bundle = unzipSync(contents['exports/' + manifest.exports[0].name]);
  const svg = strFromU8(bundle[Object.keys(bundle).find(name => name.endsWith('.svg'))!]);
  expect(svg).toContain('RIGHT');
  expect(svg).toContain('>13</text>');
  expect(svg).toContain('>38</text>');
  await button(page, 'Apply candidate').click();
  await expect(button(page, 'Undo AI changes')).toBeVisible();
  const source = await save();
  expect(source).toContain('Point2(width / 2, 35mm)');
  expect(source).toContain('Assert.Near Hole Hole');
  await button(page, 'Undo AI changes').click();
  await expect(page.getByText('AI changes undone.')).toBeVisible();
  expect(await save()).toBe(before);
});
