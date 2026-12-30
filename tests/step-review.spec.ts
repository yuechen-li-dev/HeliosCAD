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

for (const action of ['orbit', 'load all']) {
  test('opaque depth defers hidden packets until a pick and ' + action, async ({ page }) => {
    // Keep a single loader to make dispatch reproducible across CI machines.
    await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 }));
    await page.goto('/local');
    await expect(page.locator('.status-ready')).toContainText('Ready');
    // Scale the fixture about its own origin and place the small copies behind
    // the solid left of the central opening, along the initial line of sight.
    const shell = plate
      .slice(plate.indexOf('#16 ='), plate.indexOf('#352 ='))
      .replace(/#(\d+)/g, (_, n) => '#' + (Number(n) + 1000))
      .replace(
        /CARTESIAN_POINT\('',\(([^)]+)\)\)/g,
        (_, coords) =>
          "CARTESIAN_POINT('',(" +
          coords
            .split(',')
            .map((n: string, i: number) => (Number(n) * 0.075 + [-36, 36, -20][i]).toFixed(6))
            .join(',') +
          '))'
      )
      .replace(
        /((?:CIRCLE|CYLINDRICAL_SURFACE|CONICAL_SURFACE)\('',#\d+,)([\d.]+)/g,
        (_, start, radius) => start + (Number(radius) * 0.075).toFixed(6)
      );
    const copies = Array.from(
      { length: 32 },
      (_, i) => '#' + (900000 + i) + " = MANIFOLD_SOLID_BREP('Back " + i + "',#1016);"
    ).join('\n');
    await page
      .getByRole('banner')
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        ...file,
        buffer: Buffer.from(data.replace('#352 =', shell + '\n' + copies + '\n#352 ='))
      });
    const dialog = page.getByRole('dialog', { name: 'STEP inspection' });
    await expect(dialog.getByRole('status').locator('strong')).toHaveText('View loaded', { timeout: 30000 });
    const hidden = dialog.locator('[data-status=waiting]');
    const waiting = await hidden.count();
    expect(waiting).toBeGreaterThan(1);
    const row = await hidden.first().elementHandle();
    await row!.click();
    await page.waitForFunction((el) => el.dataset.status === 'ready', row!);
    await expect(hidden).toHaveCount(waiting - 1);
    if (action === 'orbit') {
      const box = (await dialog.locator('canvas').boundingBox())!;
      await page.mouse.move(box.x + 100, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + 370, box.y + box.height / 2, { steps: 8 });
      await page.mouse.up();
    } else await dialog.getByRole('button', { name: 'Load all parts' }).click();
    await expect(dialog.locator('[data-status=ready]')).toHaveCount(33, { timeout: 30000 });
  });
}
