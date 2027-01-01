import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { replaceEditorSource } from './editor';

const before = readFileSync('fixtures/cam/Plate-A.step');
const after = readFileSync('fixtures/cam/Plate-B.step');
const step = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/step', buffer });

test('two STEP files read as a diff and every change can be stepped through', async ({ page }) => {
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready');
  await page.keyboard.press('ControlOrMeta+Shift+P');
  await page.keyboard.type('Compare revisions');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Compare revisions' });
  await dialog.getByLabel('Older part').setInputFiles(step('rev-a.step', before));
  await dialog.getByLabel('Newer part').setInputFiles(step('rev-b.step', after));
  const changes = dialog.locator('.compare-change');
  await expect(changes.first()).toBeVisible({ timeout: 120_000 });
  await expect(changes.first().locator('code.before')).not.toBeEmpty();
  await page.keyboard.press('F7');
  await expect(changes.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.compare-steps [role=status]')).toContainText(/^1 of \d+$/);
  await dialog.getByRole('button', { name: 'Overlay' }).click();
  await expect(dialog.locator('figure.before')).toBeHidden();
  // The same file twice is the same part.
  await dialog.getByLabel('Newer part').setInputFiles(step('rewritten.step', before));
  await expect(dialog.locator('.compare-steps [role=status]')).toHaveText('No changes', { timeout: 120_000 });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a checkpoint is compared with the current project, by part and by source', async ({ page }) => {
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready');
  const part = (width: number) => `Model Strip {\n  units: mm\n  Box Plate { size: [${width}mm, 20mm, 5mm] }\n}\n`;
  await replaceEditorSource(page, part(50));
  await page.getByRole('tab', { name: 'Version Control' }).click();
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await expect(page.locator('.checkpoint-list li')).toHaveCount(1);
  await replaceEditorSource(page, part(60));
  await page.getByRole('button', { name: 'Compare Manual checkpoint with the current project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare revisions' });
  await expect(dialog.locator('.compare-change').first()).toBeVisible({ timeout: 120_000 });
  await expect(dialog.locator('.compare-change code.after').first()).toContainText('60');
  await dialog.getByRole('tab', { name: /Source/ }).click();
  await expect(dialog.locator('pre .before')).toContainText('50mm');
  await expect(dialog.locator('pre .after')).toContainText('60mm');
});
