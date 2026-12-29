import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function open(page: Page, file: string) {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open design…', exact: true }).click();
  await (await chooser).setFiles('../Aetheris/fixtures/Regression/Reuse/preset-' + file + '.firmament');
  const panel = page.getByRole('region', { name: 'Template dimensions' });
  await page.getByRole('tab', { name: 'Dimensions', exact: true }).click({ timeout: 35000 });
  await expect(panel).toBeVisible();
  return panel;
}

test('a shared preset can resize both brackets or fork only the lower one, in one undo step', async ({ page }) => {
  const panel = await open(page, 'stack');
  const [lower, upper] = ['Lower', 'Upper'].map(name => panel.getByRole('region', { name, exact: true }).getByLabel('Spec preset'));
  const apply = panel.getByRole('button', { name: 'Apply dimensions' });
  await lower.selectOption('Large');
  await expect(apply).toBeEnabled();
  await expect(upper).toHaveValue('Small');
  await panel.getByRole('button', { name: 'All 2 linked' }).click();
  await expect(apply).toBeEnabled();
  await expect(upper).toHaveValue('Large');
  await expect(panel.locator('dd strong', { hasText: '60mm' })).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath('shared.png') });
  await panel.getByRole('button', { name: 'Only Lower' }).click();
  await apply.click();
  await expect(upper).toBeEnabled();
  await expect(upper).toHaveValue('Small');
  await expect(lower).toHaveValue('Large');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save source', exact: true }).click();
  const text = await readFile(await (await file).path(), 'utf8');
  expect(text).toContain('Lower = Bracket<Spec: SelectedForLower>');
  expect(text).toContain('Upper = Bracket<Spec: Selected>');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(lower).toHaveValue('Small');
  await lower.selectOption('Large');
  await panel.getByRole('button', { name: 'All 2 linked' }).click();
  await apply.click();
  await expect(upper).toBeEnabled();
  await expect(upper).toHaveValue('Large');
});

test('a bad hinge fit blocks Apply with the measured contact and shows preserved PMI and machining', async ({ page }) => {
  const panel = await open(page, 'hinge');
  const preset = panel.getByLabel('Spec preset');
  const apply = panel.getByRole('button', { name: 'Apply dimensions' });
  await panel.getByLabel('Machining checks').selectOption('Hinge.Bracket');
  await preset.selectOption('Loose');
  const report = panel.getByRole('region', { name: 'Preset impact' });
  await expect(report).toContainText('PressFit');
  await expect(report).toContainText('Match the pin and bore');
  await expect(apply).toBeDisabled();
  await report.locator('summary').click();
  await expect(report).toContainText('10 → 12 mm');
  await expect(report).toContainText('CAM');
  await expect(report).toContainText('PMI');
  await page.screenshot({ path: test.info().outputPath('fit.png') });
  await preset.selectOption('Large');
  await expect(apply).toBeEnabled();
  await expect(report).toContainText('References checked');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(preset).toHaveValue('Small');
  await expect(report).toHaveCount(0);
});

test('removing two pattern members reports the lost faces and CAM operations', async ({ page }) => {
  const panel = await open(page, 'index-plate');
  await panel.getByLabel('Machining checks').selectOption('part');
  await panel.getByLabel('Spec preset').selectOption('Three');
  const report = panel.getByRole('region', { name: 'Preset impact' });
  await expect(report.locator('li', { hasText: 'Face · Missing' })).toHaveCount(2);
  await expect(report.locator('li', { hasText: 'CAM · Missing' })).toHaveCount(2);
  await expect(panel.getByRole('button', { name: 'Apply dimensions' })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('missing.png') });
  await panel.getByLabel('Spec preset').press('Escape');
  await expect(panel.getByLabel('Spec preset')).toHaveValue('Five');
});

test('the gallery combines row-dependent slider limits with an independent edit and exact undo', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Configurable risers', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Template dimensions' });
  const lower = panel.getByRole('region', { name: 'Lower', exact: true });
  const upper = panel.getByRole('region', { name: 'Upper', exact: true });
  const row = lower.getByLabel('Spec preset');
  const depth = lower.getByRole('spinbutton', { name: 'Depth' });
  const slider = lower.getByRole('slider');
  const apply = panel.getByRole('button', { name: 'Apply dimensions' });
  await expect(slider).toHaveAttribute('max', '40');
  await row.selectOption('Standard');
  await expect(slider).toHaveAttribute('max', '60');
  await expect(upper.getByRole('slider')).toHaveAttribute('max', '40');
  await depth.fill('50');
  await expect(apply).toBeEnabled();
  await row.selectOption('Compact');
  await expect(apply).toBeDisabled();
  await expect(panel.getByRole('alert')).toContainText('40 mm');
  await row.selectOption('Wide');
  await row.selectOption('Standard');
  await expect(apply).toBeEnabled();
  await expect(panel.getByRole('region', { name: 'Preset impact' })).toContainText('PMI 2');
  await page.screenshot({ path: test.info().outputPath('risers.png') });
  await apply.click();
  await expect(row).toBeEnabled();
  await expect(depth).toHaveValue('50');
  await expect(row).toHaveValue('Standard');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(row).toHaveValue('Compact');
  await expect(depth).toHaveValue('32');
});
