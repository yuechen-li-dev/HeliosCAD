import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { replaceEditorSource } from './editor';

const parts = '../Aetheris/fixtures/Canonical/DeclaredParts/parts/';
const file = (name: string, text = readFileSync(parts + name, 'utf8')) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

test('a Partdown part joins an assembly, goes stale when edited, and comes back when it is exported again', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  const banner = page.getByRole('banner'), caption = page.locator('.viewport-caption');
  await banner.locator('input[type=file]').setInputFiles({ name: 'drive.firmasm', mimeType: 'text/plain', buffer: Buffer.from(
    readFileSync('../Aetheris/fixtures/Canonical/DeclaredParts/pedestal-drive.firmasm', 'utf8').replace('Step("parts/pedestal")', 'Step("pedestal")')) });
  await expect(page.getByText(/matched 0 files/).first()).toBeVisible({ timeout: 90_000 }); // the part is not there yet
  await page.getByLabel('Add files to the project').setInputFiles(['pedestal.part', 'pedestal.step', 'pedestal.faces.json'].map(name => file(name)));
  await expect(caption).toContainText('Compiled geometry', { timeout: 60_000 });

  await page.getByRole('tab', { name: 'Files' }).click();
  const explorer = page.getByLabel('Project explorer');
  await expect(explorer.getByText('pedestal.faces.json')).toHaveCount(0);
  await explorer.getByLabel('pedestal.part').click();
  const panel = page.getByLabel('Partdown part');
  await expect(panel.getByRole('status')).toHaveAttribute('data-state', 'current');
  // Highlighted as Partdown: a keyword and a name do not share a colour.
  const color = (text: string) => page.locator('.view-line span span', { hasText: text }).first().evaluate(span => getComputedStyle(span).color);
  await expect(page.locator('.view-line span span', { hasText: /^param$/ }).first()).toBeVisible();
  expect(await color('param')).not.toBe(await color('width'));

  const bore = panel.getByLabel('Bearing bore');
  await bore.fill('40'); await bore.press('Enter');
  await expect(bore).toHaveAttribute('aria-invalid', 'true');
  await bore.fill('32'); await bore.press('Enter');
  await expect(panel.getByRole('status')).toHaveAttribute('data-state', 'changed');
  await expect(panel).toContainText('exported at 30');
  await expect(caption).toContainText('source changed');
  await banner.getByRole('button', { name: 'Build', exact: true }).click();
  await expect(page.getByText(/'pedestal.part' has changed since/).first()).toBeVisible({ timeout: 60_000 });

  await page.getByLabel('Add files to the project').setInputFiles([file('pedestal.part')]);
  await expect(panel.getByRole('status')).toHaveAttribute('data-state', 'current');
  await expect(caption).toContainText('Compiled geometry', { timeout: 60_000 });
});

test('an exported part opens on its own, already declared', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles(['pedestal.part', 'pedestal.step', 'pedestal.faces.json'].map(name => file(name)));
  await expect(page.locator('.viewport-caption')).toContainText('Compiled geometry', { timeout: 90_000 });
  await page.getByRole('tab', { name: 'Source' }).click();
  await expect(page.getByLabel('Firmament editor')).toContainText('Param bore_d');
});

test('the sizes of a part family are asked for, added and checked', async ({ page }) => {
  test.setTimeout(180_000);
  const root = '../Aetheris/fixtures/Canonical/DeclaredParts/', variants = parts + 'pedestal.variants/';
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles([
    { name: 'family.firmasm', mimeType: 'text/plain', buffer: Buffer.from(readFileSync(root + 'pedestal-family.firmasm', 'utf8').replace('Step("parts/pedestal")', 'Step("pedestal")')) }, file('pedestal.part')]);
  await expect(page.getByText(/Pedestal<bore: 34mm, wall: 7mm> is not built yet/).first()).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Add files to the project').setInputFiles(readdirSync(variants).map(name => ({ name, mimeType: 'text/plain', buffer: readFileSync(variants + name) })));
  await expect(page.locator('.viewport-caption')).toContainText('Compiled geometry', { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Files' }).click();
  await page.getByLabel('Project explorer').getByLabel('pedestal.part').click();
  await expect(page.getByLabel('Partdown part').getByRole('status')).toContainText('Every size');
});

test('a generic unit builds its own housing and shaft, and follows an edited size', async ({ page }) => {
  test.setTimeout(240_000);
  const root = '../Aetheris/fixtures/Canonical/DeclaredParts/', variants = parts + 'pedestal.variants/';
  const files = Object.fromEntries([['drives.firmasm', readFileSync(root + 'drive-units.firmasm', 'utf8')], ['parts/pedestal.part', readFileSync(parts + 'pedestal.part', 'utf8')],
    ...readdirSync(variants).map(name => ['parts/pedestal.variants/' + name, readFileSync(variants + name, 'utf8')])].map(([name, text]) => [name, strToU8(text)]));
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'drives.helios.zip', mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ ...files, 'helios-workspace.json': strToU8(JSON.stringify({ schema: 'helios/workspace/1', root: 'drives.firmasm' })) })) });
  await expect(page.locator('.viewport-caption')).toContainText('Compiled geometry', { timeout: 90_000 });
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  await replaceEditorSource(page, new TextDecoder().decode(files['drives.firmasm']).replace('DriveUnit<bore: 24mm>', 'DriveUnit<bore: 34mm>'));
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await expect(page.locator('.viewport-caption')).toContainText('Compiled geometry', { timeout: 60_000 });
  await replaceEditorSource(page, new TextDecoder().decode(files['drives.firmasm']).replace('DriveUnit<bore: 24mm>', 'DriveUnit<bore: 26mm>'));
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await expect(page.getByText(/Pedestal<bore: 26mm, wall: 7mm> is not built yet/).first()).toBeVisible({ timeout: 60_000 });
});

test('one unit takes any housing, and its shaft follows the housing it is given', async ({ page }) => {
  test.setTimeout(240_000);
  const root = '../Aetheris/fixtures/Canonical/DeclaredParts/', variants = parts + 'pedestal.variants/', source = readFileSync(root + 'any-housing.firmasm', 'utf8');
  const files = Object.fromEntries([['any.firmasm', source], ...['pedestal.part', 'pedestal.step', 'pedestal.faces.json'].map(name => ['parts/' + name, readFileSync(parts + name, 'utf8')]),
    ...readdirSync(variants).map(name => ['parts/pedestal.variants/' + name, readFileSync(variants + name, 'utf8')])].map(([name, text]) => [name, strToU8(text)]));
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'any.helios.zip', mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ ...files, 'helios-workspace.json': strToU8(JSON.stringify({ schema: 'helios/workspace/1', root: 'any.firmasm' })) })) });
  const caption = page.locator('.viewport-caption'), build = page.getByRole('button', { name: 'Build', exact: true });
  await expect(caption).toContainText('Compiled geometry', { timeout: 90_000 });
  await replaceEditorSource(page, source.replace('H: Bought', 'H: RoundHousing<bore: 31mm>'));
  await expect(caption).toContainText('source changed');
  await build.click();
  await expect(caption).toContainText('Compiled geometry', { timeout: 60_000 });
  await replaceEditorSource(page, source.replace('H: Bought', 'H: Shaft<D: 20mm>'));
  await build.click();
  await expect(page.getByText(/Shaft<D: 20mm> does not satisfy BearingHousing/).first()).toBeVisible({ timeout: 60_000 });
});

test('a housing whose bolts are not where its layout says is refused by name and place', async ({ page }) => {
  test.setTimeout(240_000);
  const root = '../Aetheris/fixtures/Canonical/DeclaredParts/', variants = parts + 'pedestal.variants/', source = readFileSync(root + 'housing-layout.firmasm', 'utf8');
  const files = Object.fromEntries([['layout.firmasm', source], ...['pedestal.part', 'pedestal.step', 'pedestal.faces.json'].map(name => ['parts/' + name, readFileSync(parts + name, 'utf8')]),
    ...readdirSync(variants).map(name => ['parts/pedestal.variants/' + name, readFileSync(variants + name, 'utf8')])].map(([name, text]) => [name, strToU8(text)]));
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'layout.helios.zip', mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ ...files, 'helios-workspace.json': strToU8(JSON.stringify({ schema: 'helios/workspace/1', root: 'layout.firmasm' })) })) });
  const caption = page.locator('.viewport-caption'), build = page.getByRole('button', { name: 'Build', exact: true });
  await expect(caption).toContainText('Compiled geometry', { timeout: 90_000 });
  await replaceEditorSource(page, source.replace('BoltB { center: [45mm', 'BoltB { center: [47mm'));
  await expect(caption).toContainText('source changed');
  await build.click();
  await expect(page.getByText(/Bolts has nothing at B \(45, -25\)/).first()).toBeVisible({ timeout: 60_000 });
});
