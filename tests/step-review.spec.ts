import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Reach the large-file path with local fixture text. Reuse the shell so a successful
// inspection also exercises the deliberately overlapping editable-import control.
const plate = readFileSync('fixtures/cam/Plate-A.step', 'utf8');
const data = plate.replace('DATA;', 'DATA;\n/*' + ' '.repeat(8 * 1024 * 1024) + '*/\n');
const file = {
  name: 'two-plates.step',
  mimeType: 'application/step',
  buffer: Buffer.from(
    data.replace(/(#15 = MANIFOLD_SOLID_BREP[^;]+;)/, "$1\n#900000 = MANIFOLD_SOLID_BREP('Copy',#16);")
  )
};

test('read-only inspection preserves the current workspace, supports isolation and can be cancelled', async ({
  page
}) => {
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready');
  const input = page.getByRole('banner').locator('input[type=file]').first();
  await page.getByRole('tab', { name: 'Source', exact: true }).click();
  const editor = page.locator('.monaco-editor .view-lines').first();
  await editor.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.insertText('\n// keep this draft');
  await expect(editor).toContainText('keep this draft');
  const title = await page.locator('.workspace-identity small').innerText();
  const dialog = page.getByRole('dialog', { name: 'STEP inspection' });
  await input.setInputFiles(file);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await input.setInputFiles(file);
  await expect(dialog.locator('canvas')).toHaveAttribute('data-instances', '2');
  await dialog.getByRole('searchbox').fill('Copy');
  await dialog.locator('.step-list button').click();
  await dialog.getByRole('button', { name: 'Isolate part' }).click();
  await expect(dialog.locator('canvas')).toHaveAttribute('data-instances', '1');
  await dialog.getByRole('button', { name: 'Show all' }).click();
  await expect(dialog.locator('canvas')).toHaveAttribute('data-instances', '2');
  await dialog.getByRole('button', { name: 'Measure', exact: true }).click();
  await dialog.locator('canvas').click();
  await expect(dialog.locator('.step-card')).toContainText('second shaded surface');
  const box = (await dialog.locator('canvas').boundingBox())!;
  await dialog.locator('canvas').click({ position: { x: box.width / 2 + 15, y: box.height / 2 } });
  await expect(dialog.locator('.step-card')).toContainText('Mesh distance');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(editor).toContainText('keep this draft');
  await expect(page.locator('.workspace-identity small')).toHaveText(title);
  await expect(page.getByRole('banner').getByRole('button', { name: 'Import STEP' })).toBeEnabled();
});

test('home can inspect an assembly, then open a large single solid for editing', async ({ page }) => {
  await page.goto('/');
  const input = page.locator('input[type=file][accept*=".step"]').first();
  const dialog = page.getByRole('dialog', { name: 'STEP inspection' });
  await input.setInputFiles(file);
  await expect(dialog.locator('canvas')).toHaveAttribute('data-instances', '2');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await input.setInputFiles({ ...file, name: 'OnePlate.step', buffer: Buffer.from(data) });
  await expect(page.locator('.workspace-identity small')).toContainText('OnePlate');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.status-ready')).toContainText('Ready');
});

test('large inspection dispatches an independent geometry packet for each definition', async ({ page }) => {
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready');
  const input = page.getByRole('banner').locator('input[type=file]').first();
  const copies = Array.from(
    { length: 9 },
    (_, i) => '#' + (900000 + i) + " = MANIFOLD_SOLID_BREP('Clone " + i + "',#16);"
  ).join('\n');
  await input.setInputFiles({
    ...file,
    buffer: Buffer.from(data.replace(/(#15 = MANIFOLD_SOLID_BREP[^;]+;)/, '$1\n' + copies))
  });
  const dialog = page.getByRole('dialog', { name: 'STEP inspection' });
  const canvas = dialog.locator('canvas');
  await expect(canvas).toHaveAttribute('data-instances', '10', { timeout: 30000 });
  await expect(dialog.locator('[data-status=ready]')).toHaveCount(10);
  const stats = JSON.parse((await canvas.getAttribute('data-scheduling'))!);
  expect(stats.fallbacks).toBe(0);
  expect(stats.lanes.reduce((n: number, lane: { jobs: number }) => n + lane.jobs, 0)).toBe(10);
  await page.keyboard.press('Escape');
});
