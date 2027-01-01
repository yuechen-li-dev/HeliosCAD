import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { TelosCamera } from '@aetheris/three-telos';

export async function clickWorld(page: Page, point: readonly number[]) {
  const canvas = page.locator('[data-testid="viewport"] canvas');
  const state = JSON.parse((await canvas.getAttribute('data-surface-inspection'))!).camera;
  const rect = (await canvas.boundingBox())!; const camera = new TelosCamera();
  camera.mode = state.mode; camera.span = state.span; camera.position.fromArray(state.position);
  camera.target.fromArray(state.target); camera.up.fromArray(state.up); camera.resize(rect.width, rect.height);
  const pixel = camera.project(point); await page.mouse.click(rect.x + pixel[0], rect.y + pixel[1]);
}

export async function apply(page: Page) {
  const panel = page.locator('.authoring-panel');
  await expect(panel.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.status-ready')).toContainText('Ready');
}

export async function save(page: Page, name: string) {
  await page.getByRole('button', { name: 'Export ▾', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected format', exact: true }).click();
  const path = test.info().outputPath(name + '.step');
  await (await download).saveAs(path);
  const text = await readFile(path, 'utf8');
  expect(text).toMatch(/ORIENTED_EDGE\('',\s*\*,\s*\*,/);
  return text;
}

/** An edit keeps the source's requirements. If one contradicts it, leave the annotations out to go on testing the shape. */
export async function leaveOutIfRefused(page: Page) {
  const panel = page.locator('.authoring-panel');
  const all = panel.getByLabel('Leave out every annotation');
  const ready = panel.getByRole('button', { name: 'Apply', exact: true });
  await expect(async () => expect(await all.isVisible() || await ready.isEnabled()).toBe(true)).toPass({ timeout: 60_000 });
  if (await all.isVisible() && !await all.isChecked()) await all.check();
}
