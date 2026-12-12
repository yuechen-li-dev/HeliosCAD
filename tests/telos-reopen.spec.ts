import { test, expect } from '@playwright/test';
import { readFile, stat } from 'node:fs/promises';
import { pickNearCenter, replaceEditorSource } from './editor';

const source = 'Model TelosReopen {\n    Units: mm\n    Box Body { Size: [30mm, 20mm, 10mm] }\n}\n';

test('register, model, save, return in a fresh browser context, rebuild, and export STEP', async ({ browser }) => {
  const milliseconds: Record<string, number> = {};
  const email = `telos-${Date.now()}@example.test`;
  const password = 'Correct-Helios-Password-2026';
  const first = await browser.newContext({ acceptDownloads: true });
  const page = await first.newPage();
  await page.goto('/discover');
  await page.getByRole('button', { name: 'My Projects' }).click();
  await page.getByRole('button', { name: 'New to Helios? Create an account' }).click();
  await page.getByLabel('Name').fill('Telos User');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  await page.getByLabel('Project name').fill('Telos block');
  let started = performance.now();
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.locator('.monaco-editor')).toBeVisible();
  milliseconds.createAndInitialBuild = Math.round(performance.now() - started);
  // The part is written in the editor; inserting from the palette is covered by the shell's unit tests.
  await replaceEditorSource(page, source);
  await page.locator('.rebuild-inline').click();
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await expect(page.locator('.statusbar')).toContainText('No problems');
  started = performance.now();
  await page.locator('.cloud-editor-actions .cloud-save').click();
  await expect(page.locator('.cloud-save-state')).toHaveText('Saved');
  milliseconds.save = Math.round(performance.now() - started);
  await first.close();

  const second = await browser.newContext({ acceptDownloads: true });
  const returnPage = await second.newPage();
  await returnPage.goto('/discover');
  await returnPage.getByRole('button', { name: 'My Projects' }).click();
  await returnPage.getByLabel('Email').fill(email);
  await returnPage.getByLabel('Password').fill(password);
  started = performance.now();
  await returnPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(returnPage.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  milliseconds.signInAndList = Math.round(performance.now() - started);
  started = performance.now();
  await returnPage.getByRole('button', { name: /Telos block/ }).first().click();
  await expect(returnPage.locator('.view-lines')).toContainText('Box Body');
  await expect(returnPage.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  milliseconds.openAndBuild = Math.round(performance.now() - started);
  // The reopened model is pickable: search outward from the framed centre rather than at fixed pixels.
  expect(await pickNearCenter(returnPage, async () => !!(await returnPage.locator('.inspector').textContent())?.includes('Face ID'))).toBe(true);
  await returnPage.locator('.inspector-actions').getByRole('button', { name: 'Go to Source' }).click();
  await expect(returnPage.getByRole('textbox', { name: 'Editor content' })).toBeFocused();
  await returnPage.screenshot({ path: 'test-results/telos-editor.png', fullPage: true });
  await returnPage.getByRole('button', { name: 'Export ▾', exact: true }).click();
  const downloadPromise = returnPage.waitForEvent('download');
  await returnPage.getByRole('button', { name: 'Download selected format', exact: true }).click();
  const download = await downloadPromise;
  // Named for the project, made safe as a file name.
  expect(download.suggestedFilename()).toMatch(/^Telos[ _]block\.step$/);
  const stepPath = (await download.path())!;
  expect((await stat(stepPath)).size).toBeGreaterThan(1000);
  expect((await readFile(stepPath, 'utf8')).startsWith('ISO-10303-21;')).toBe(true);
  console.log('TELOS_X0_LOCAL_LATENCIES_MS', JSON.stringify(milliseconds));
  await second.close();
});
