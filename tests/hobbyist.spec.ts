import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { packProject, unpackProject } from '../src/app/localProject';
import { clickWorld } from './clickWorld';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const panel = (page: Page) => page.locator('.authoring-panel');
const ready = (page: Page) => expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });

async function commit(page: Page) {
  await expect(panel(page).getByRole('status')).toContainText('Preview ready');
  await panel(page).getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel(page)).toBeHidden();
  await ready(page);
}

async function download(page: Page, format: 'step' | 'firmament') {
  if (format === 'step') await button(page, 'Export ▾').click();
  const event = page.waitForEvent('download');
  await button(page, format === 'step' ? 'Download selected format' : 'Save source').click();
  const path = test.info().outputPath('design.' + format);
  await (await event).saveAs(path);
  return readFile(path, 'utf8');
}

async function exportStl(page: Page) {
  await button(page, 'Export ▾').click();
  const dialog = page.getByRole('dialog', { name: 'Export formats' });
  await dialog.getByRole('checkbox', { name: /^STL/ }).check();
  await dialog.getByRole('checkbox', { name: /^STEP AP242/ }).uncheck();
  const event = page.waitForEvent('download');
  await button(page, 'Download selected format').click();
  const path = test.info().outputPath('design.stl');
  await (await event).saveAs(path);
  const bytes = await readFile(path);
  const count = bytes.readUInt32LE(80);
  expect(bytes.length).toBe(84 + count * 50);
  const edges = new Set<string>();
  let volume = 0;
  for (let index = 0; index < count; index++) {
    const start = 84 + index * 50 + 12;
    const points = [0, 12, 24].map(offset => [0, 4, 8].map(axis => bytes.readFloatLE(start + offset + axis)));
    // Signed tetrahedra check the exported facets, independently of the kernel's analytic volume.
    const [a, b, c] = points;
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1])
      + a[1] * (b[2] * c[0] - b[0] * c[2])
      + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    for (let i = 0; i < 3; i++) edges.add(points[i] + '/' + points[(i + 1) % 3]);
  }
  expect(count).toBeGreaterThan(0);
  expect(edges.size).toBe(3 * count);
  expect([...edges].filter(edge => !edges.has(edge.split('/').reverse().join('/')))).toEqual([]);
  return volume;
}

test('a centered spacer survives Home, an example, reload and reopening the download', async ({ page }) => {
  await page.goto('/');
  await button(page, 'New part').click();
  const base = panel(page).getByLabel('Base shape');
  await expect(base).toBeVisible({ timeout: 90_000 });
  await base.selectOption({ label: 'Cylinder' });
  await panel(page).getByLabel('Radius', { exact: true }).fill('10');
  await panel(page).getByLabel('Height', { exact: true }).fill('20');
  await panel(page).getByRole('button', { name: 'Preview', exact: true }).click();
  await commit(page);
  await button(page, 'Top').click();
  await clickWorld(page, [0, 0, 20]);
  await button(page, 'Add bore from top').click();
  const diameter = panel(page).getByLabel('Diameter', { exact: true });
  await expect(diameter).toHaveValue('6');
  await diameter.fill('20');
  await expect(panel(page).getByRole('alert')).toContainText('inside the cylinder rim');
  await expect(panel(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await diameter.fill('6');
  await commit(page);
  await button(page, 'Iso').click();
  // Two four-arc outer rims and two bore circles, with no longitudinal patch seams.
  await expect(page.locator('[data-testid="viewport"] canvas')).toHaveAttribute('data-surface-inspection', /"visibleEdges":10\b/);
  await page.screenshot({ path: test.info().outputPath('spacer.png') });
  await button(page, 'Aetheris Helios home').click();
  const resume = page.getByRole('region', { name: 'Local drafts' }).getByRole('button', { name: /^Untitled part/ });
  await expect(resume).toBeVisible();
  await button(page, 'Rename local draft of Untitled part').click();
  await page.getByLabel('Design name').fill('Desk spacer');
  await button(page, 'Save name').click();
  await expect(button(page, 'Rename local draft of Desk spacer')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('home.png') });
  await button(page, 'Open Simple bracket').click();
  await ready(page);
  await page.reload();
  await page.getByRole('region', { name: 'Local drafts' }).getByRole('button', { name: /^Desk spacer/ }).click();
  await ready(page);
  const suggested = page.waitForEvent('download');
  const source = await download(page, 'firmament');
  expect((await suggested).suggestedFilename()).toBe('Desk spacer.firmament');
  expect(source).toContain('Cylinder');
  expect(source).toContain('Hole<Shaft>');
  await button(page, 'Aetheris Helios home').click();
  await page.locator('input[type=file]').setInputFiles({ name: 'spacer.firmament', mimeType: 'text/plain', buffer: Buffer.from(source) });
  await ready(page);
  expect(await download(page, 'firmament')).toBe(source);
  const step = await download(page, 'step');
  expect(step).toContain('CLOSED_SHELL');
  expect(step.match(/CYLINDRICAL_SURFACE\(/g)!.length).toBeGreaterThan(1);
  const volume = await exportStl(page);
  const annulus = Math.PI * (10 ** 2 - 3 ** 2) * 20;
  expect(Math.abs(volume / annulus - 1)).toBeLessThan(0.0005);
});

test('pick two straight corners in succession on a drilled key tag', async ({ page }) => {
  await page.goto('/');
  await expect(button(page, 'Open design…')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'tag.firmament', mimeType: 'text/plain',
    buffer: Buffer.from('Model Tag { Units: mm\n Box Body { Size: [60mm, 25mm, 4mm] }\n Modify Body { Hole<Shaft> Ring { On: face(+Z) Center: Point2(23mm, 0mm) Diameter: 5mm End: ThroughAll } }\n}') });
  await ready(page);
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  for (const x of [30, -30]) {
    await button(page, 'Front').click();
    await page.getByRole('group', { name: 'Pick geometry' }).getByRole('button', { name: 'Edges', exact: true }).click();
    await clickWorld(page, [x, -12.5, 2]);
    await button(page, 'Fillet selected edge').click({ timeout: 30000 });
    await panel(page).getByLabel('Radius', { exact: true }).fill('5');
    await commit(page);
  }
  const source = await download(page, 'firmament');
  expect(source.match(/EdgeFinish/g)).toHaveLength(2);
  expect(source).toContain('Hole<Shaft>');
  const step = await download(page, 'step');
  expect(step.match(/CYLINDRICAL_SURFACE\(/g)).toHaveLength(3);
  await button(page, 'Top').click();
  await exportStl(page);
  await page.screenshot({ path: test.info().outputPath('tag.png') });
  expect(step).toContain('CLOSED_SHELL');
});

test('a portable workspace keeps its root and assets after an unfinished edit and reload', async ({ page }) => {
  await page.goto('/');
  const name = 'spacer.firmament';
  const documents = { [name]: 'Model Test { Units: mm\n Box Blank { Size: [40mm, 20mm, 10mm] }\n}', 'parts/original.stp': 'asset\r\n' };
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open design…').click();
  await (await chooser).setFiles({ name: 'part.helios.zip', mimeType: 'application/zip',
    buffer: Buffer.from(packProject({ root: name, documents })) });
  await ready(page);
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(' unfinished');
  await expect(page.locator('.workspace-identity')).toContainText('Saved locally');
  await page.reload();
  await page.getByRole('region', { name: 'Local drafts' }).getByRole('button', { name: /^spacer/ }).click();
  const event = page.waitForEvent('download');
  await button(page, 'Save workspace').click();
  const path = test.info().outputPath('recovered.helios.zip');
  await (await event).saveAs(path);
  const restored = unpackProject(await readFile(path));
  expect(restored.root).toBe(name);
  expect(restored.documents[name]).toContain('unfinished');
  expect(restored.documents['parts/original.stp']).toBe(documents['parts/original.stp']);
});

test('when local storage is unavailable, cancel Home and download the unsaved edit', async ({ page }) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      if (name === 'helios-checkpoints') throw new DOMException('Blocked', 'SecurityError');
      return open.call(this, name, version);
    };
  });
  await page.goto('/');
  await button(page, 'Open Simple bracket').click();
  await ready(page);
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText(' // keep this');
  await expect(page.locator('.draft-failure')).toBeVisible();
  let warning = '';
  page.once('dialog', async dialog => { warning = dialog.message(); await dialog.dismiss(); });
  await button(page, 'Aetheris Helios home').click();
  expect(warning).toContain('lose your edits');
  const event = page.waitForEvent('download');
  await button(page, 'Download a copy').click();
  const path = test.info().outputPath('emergency.firmament');
  await (await event).saveAs(path);
  expect(await readFile(path, 'utf8')).toContain('// keep this');
  await button(page, 'Aetheris Helios home').click();
  await expect(button(page, 'New part')).toBeVisible();
});
