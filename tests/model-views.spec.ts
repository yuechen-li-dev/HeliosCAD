import { expect, test } from '@playwright/test';

test('WebGL sections a bored spacer without offering assembly actions', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('helios.viewport.renderer', 'webgl'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Adjustable spacer' }).click();
  const controls = page.getByRole('group', { name: 'Model views' });
  await expect(controls).toBeVisible({ timeout: 90_000 });
  await expect(controls.getByRole('button', { name: 'Explode' })).toHaveCount(0);
  await controls.getByRole('button', { name: 'Section', exact: true }).click();
  await controls.getByLabel('View axis').selectOption('2');
  const canvas = page.locator('[data-display-host="transitional-webgl"] canvas').first();
  await expect(canvas).toHaveAttribute('data-model-view', /section.*"caps":1/);
  await page.screenshot({ path: info.outputPath('spacer.png') });
  await controls.getByRole('button', { name: 'Reset view' }).click();
  await expect(canvas).not.toHaveAttribute('data-model-view', /.+/);
});

test('section and explode a planetary assembly, then return to its original view', async ({ page }, info) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Planetary gearset' }).click();
  const controls = page.getByRole('group', { name: 'Model views' });
  const button = (name: string) => controls.getByRole('button', { name, exact: true });
  await expect(button('Explode')).toBeVisible({ timeout: 180_000 });
  const canvas = page.getByLabel('3D viewport', { exact: true }).locator('canvas').first();
  await expect(canvas).toBeVisible();
  await button('Section').click();
  await expect(button('Section')).toHaveAttribute('aria-pressed', 'true');
  await controls.getByLabel('View axis').selectOption('1');
  await button('Flip').click();
  await expect(button('Flip')).toHaveAttribute('aria-pressed', 'true');
  await button('Flip').click();
  await controls.getByLabel('Section position').fill('48');
  await expect(controls).toContainText('48%');
  await expect(canvas).toHaveAttribute('data-model-view', /section.*"caps":5/);
  await page.screenshot({ path: info.outputPath('section.png') });
  await button('Explode').click();
  await controls.getByLabel('Explosion distance').fill('60');
  await expect(canvas).toHaveAttribute('data-model-view', /explode.*"parts":9/);
  await page.screenshot({ path: info.outputPath('exploded.png') });
  await button('Reset view').click();
  await expect(canvas).not.toHaveAttribute('data-model-view', /.+/);
  await expect(button('Explode')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('Motion clip')).toHaveValue('SevenTurns');
});
