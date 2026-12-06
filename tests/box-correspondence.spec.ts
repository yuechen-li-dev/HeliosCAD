import { test, expect } from '@playwright/test';
import { replaceEditorSource } from './editor';

test('Box top face keeps its source selector through browser picking', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/discover');
  await page.getByRole('button', { name: 'My Projects' }).click();
  await page.getByRole('button', { name: 'New to Helios? Create an account' }).click();
  await page.getByLabel('Name').fill('Correspondence Witness');
  await page.getByLabel('Email').fill(`correspondence-${Date.now()}@example.test`);
  await page.getByLabel('Password').fill('Correct-Helios-Password-2026');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  await page.getByLabel('Project name').fill('Box correspondence');
  await page.getByRole('button', { name: 'Create project' }).click();
  const editor = page.locator('.monaco-editor');
  await expect(editor).toBeVisible();
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await replaceEditorSource(page, 'Model BoxWitness {\n    Units: mm\n    Box Body { Size: [40mm, 30mm, 8mm] }\n}\n');
  await page.getByRole('button', { name: '↻ Rebuild' }).click();
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await expect(page.locator('.statusbar')).toContainText('No problems');
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await expect(page.locator('.statusbar')).toContainText('Orthographic');
  const canvas = page.locator('.viewport-canvas canvas');
  await expect(canvas).toBeVisible();
  await canvas.screenshot({ path: 'test-results/box-top.png' });
  const bounds = await canvas.boundingBox();
  expect(bounds).not.toBeNull();
  await canvas.click({ position: { x: bounds!.width / 2, y: bounds!.height / 2 } });
  await expect(page.locator('.inspector')).toContainText('face(+Z)');
  await expect(page.locator('.inspector')).toContainText('Semantic fields');
  await expect(page.locator('.inspector')).toContainText('Size');
  await page.getByRole('button', { name: 'Copy Selector' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('face(+Z)');
  await page.locator('.inspector-actions').getByRole('button', { name: 'Go to Source' }).click();
  await expect(page.getByRole('textbox', { name: 'Editor content' })).toBeFocused();


  await page.getByRole('button', { name: 'Right', exact: true }).click();
  await page.waitForTimeout(800);
  await canvas.click({ position: { x: bounds!.width / 2, y: bounds!.height / 2 } });
  await expect(page.locator('.inspector')).toContainText('face(+X)');
  await page.getByRole('button', { name: 'Front', exact: true }).click();
  await canvas.click({ position: { x: bounds!.width / 2, y: bounds!.height / 2 } });
  await expect(page.locator('.inspector')).toContainText('face(-Y)');


  await replaceEditorSource(page, 'Model BoxWitness {\n    Units: mm\n    Box Body { Size: [45mm, 30mm, 8mm] }\n}\n');
  await page.getByRole('button', { name: '↻ Rebuild' }).click();
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await canvas.click({ position: { x: bounds!.width / 2, y: bounds!.height / 2 } });
  await expect(page.locator('.inspector')).toContainText('Body.face(+Z)');
  await expect(page.locator('.inspector')).toContainText('face(+Z)');
  await page.getByRole('button', { name: 'Reference Face in Source' }).click();
  await expect(page.locator('.view-lines')).toContainText('Pmi { Datum SelectedFace1 { Target: face(+Z) } }');
  await page.getByRole('button', { name: '↻ Rebuild' }).click();
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await expect(page.locator('.statusbar')).toContainText('No problems');
});
