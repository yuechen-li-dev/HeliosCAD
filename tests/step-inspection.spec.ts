import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('STEP inspection distinguishes the reported CAD system, translator and measured gaps', async ({ page }) => {
  const block = await readFile('../Aetheris/testdata/step242/handcrafted/baseline/block-basic.step', 'utf8');
  // Offset a vertex by 5 µm while preserving its three incident lines.
  const source = block.replace("#25 = CARTESIAN_POINT('',(0.,0.,0.));", "#25 = CARTESIAN_POINT('',(0.005,0.,0.));");
  expect(source).not.toBe(block);
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toHaveText('Ready', { timeout: 90_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({
    name: 'offset.step', mimeType: 'application/step', buffer: Buffer.from(source),
  });
  const report = page.locator('.step-inspection');
  await expect(report).toContainText('FreeCAD');
  await expect(report).toContainText('Open CASCADE STEP processor');
  await expect(report).toContainText('6 / 6');
  await expect(report.getByText('5 µm', { exact: true })).toBeVisible();
  await report.getByText(/Measured gaps/).click();
  await expect(report.getByText(/miss a vertex/)).toBeVisible();
  await expect(page.locator('.status-ready')).toHaveText('Ready');
});
