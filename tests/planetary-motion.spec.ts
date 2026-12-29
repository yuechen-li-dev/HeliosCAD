import { test, expect } from '@playwright/test';

test('planetary drive plays seven input turns, scrubs and switches to a closed loop', async ({ page }, info) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Planetary gearset' }).click();
  const strip = page.getByRole('group', { name: 'Motion', exact: true });
  const slider = strip.getByLabel('Motion time');
  const clips = strip.getByLabel('Motion clip');
  const values = strip.getByLabel('Joint values');
  await expect(clips).toHaveValue('SevenTurns', { timeout: 180_000 });
  const viewport = page.getByLabel('3D viewport', { exact: true });
  await expect(viewport).toBeVisible();
  await strip.getByLabel('Play', { exact: true }).click();
  await expect(strip.getByLabel('Pause', { exact: true })).toBeVisible();
  await expect(values).toContainText('Sun 7 rev', { timeout: 25_000 });
  await expect(values).toContainText('Carrier 2 rev');
  await expect(values).toContainText('Planets -6.667 rev relative to carrier');
  await expect(strip).toHaveAttribute('data-moved', /[1-9]/);
  await page.screenshot({ path: info.outputPath('seven-turns.png') });

  await slider.fill('0.875');
  await expect(values).toContainText('Carrier 0.25 rev');
  const sequence = page.getByRole('button', { name: 'Sequence', exact: true });
  await expect(sequence).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('quarter-turn.png') });
  await clips.selectOption('Continuous');
  await slider.fill('21');
  await expect(values).toContainText('Carrier 6 rev');
  await strip.getByRole('button', { name: 'Reset' }).click();
  await expect(slider).toHaveValue('0');
  await expect(values).toHaveCount(0);
  await expect(sequence).toBeVisible();
});
