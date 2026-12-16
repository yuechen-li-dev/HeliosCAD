import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('tune a spacer from the template contract, preview, cancel and commit exact dimensions', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Adjustable spacer', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Template dimensions' });
  const bore = panel.getByRole('slider', { name: 'Bore Diameter slider' });
  const diameter = panel.getByRole('spinbutton', { name: 'Outside Diameter' });
  const apply = panel.getByRole('button', { name: 'Apply dimensions' });
  await expect(diameter).toBeEnabled({ timeout: 90000 });
  await expect(bore).toHaveAttribute('max', '16');
  await page.screenshot({ path: test.info().outputPath('before.png') });
  await bore.press('End');
  await expect(apply).toBeEnabled();
  await expect(page.locator('.authoring-preview-banner')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Source' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Export ▾' })).toBeDisabled();
  await expect(diameter).toHaveAttribute('min', '20');
  await diameter.fill('14');
  await expect(panel.getByRole('alert')).toContainText('at least 20 mm');
  await expect(apply).toBeDisabled();
  await expect(page.locator('.authoring-preview-banner')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('refusal.png') });
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(diameter).toHaveValue('20');
  await expect(bore).toHaveValue('6');
  await diameter.fill('32.5');
  await expect(bore).toHaveAttribute('max', '28.5');
  const box = (await bore.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .68, box.y + box.height / 2, { steps: 14 });
  // A preview must finish while the thumb is still held, not only on release.
  await expect(apply).toBeEnabled();
  await expect(diameter).toHaveAttribute('min', String(Number(await bore.inputValue()) + 4));
  await page.mouse.up();
  const boreValue = await bore.inputValue();
  expect(Number(boreValue)).toBeGreaterThan(15);
  await page.screenshot({ path: test.info().outputPath('preview.png') });
  await apply.click();
  await expect(diameter).toBeEnabled();
  await expect(diameter).toHaveValue('32.5');
  await expect(bore).toHaveValue(boreValue);
  await expect(page.locator('.status-ready')).toContainText('Ready');
  await page.screenshot({ path: test.info().outputPath('after.png') });
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save source', exact: true }).click();
  const source = await readFile(await (await file).path(), 'utf8');
  expect(source).toContain('OutsideDiameter: 32.5mm, BoreDiameter: ' + boreValue + 'mm, Height: 20mm');
  expect(source).toContain('Require dimensions => SpacerLimits(OutsideDiameter, BoreDiameter, Height)');
  await page.getByRole('button', { name: 'Export ▾', exact: true }).click();
  const exported = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected format', exact: true }).click();
  const step = await readFile(await (await exported).path(), 'utf8');
  const radii = [...step.matchAll(/CYLINDRICAL_SURFACE\([^,]*,#\d+,([^\)]+)\)/g)].map(match => Number(match[1]));
  expect(radii).toContain(16.25);
  expect(radii).toContain(Number(boreValue) / 2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(diameter).toHaveValue('20');
  await expect(bore).toHaveValue('6');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(diameter).toHaveValue('32.5');
  await expect(bore).toHaveValue(boreValue);
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Model graph' })).toBeVisible();
});

test('a local family overrides defaults without rewriting a formula or guessing a disjoint range', async ({ page }) => {
  const model = `Concept Range(x: Length) => x > 1mm && x <= 60mm
Template<Width: Length = 25mm, Depth: Length = 10mm, Height: Length = 4mm> Model Blank {
    Units: mm
    Require stock => Range(Width) && Range(Depth)
    Require aspect => Width >= Depth || Height < 5mm
    Box Body { Size: [Width, Depth, Height] }
}
Model Test = Blank<Height: 4mm + 2mm>
`;
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open design…', exact: true }).click();
  await (await chooser).setFiles({ name: 'blank.firmament', mimeType: 'text/plain', buffer: Buffer.from(model) });
  const dimensions = page.getByRole('tab', { name: 'Dimensions', exact: true });
  await expect(dimensions).toBeVisible({ timeout: 90000 });
  await dimensions.click();
  const panel = page.getByRole('region', { name: 'Template dimensions' });
  const width = panel.getByRole('spinbutton', { name: 'Width' });
  const depth = panel.getByRole('spinbutton', { name: 'Depth' });
  const apply = panel.getByRole('button', { name: 'Apply dimensions' });
  await expect(width).toHaveValue('25');
  await expect(panel.getByRole('slider')).toHaveCount(2);
  await expect(panel.getByRole('spinbutton', { name: 'Height' })).toHaveCount(0);
  await width.fill('9');
  await expect(panel.getByRole('alert')).toContainText(/aspect/);
  await expect(apply).toBeDisabled();
  await width.fill('35.125');
  await depth.fill('14');
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(width).toBeEnabled();
  await expect(depth).toHaveValue('14');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save source', exact: true }).click();
  expect(await readFile(await (await file).path(), 'utf8')).toBe(
    model.replace('4mm + 2mm>', '4mm + 2mm, Width: 35.125mm, Depth: 14mm>'));
});
