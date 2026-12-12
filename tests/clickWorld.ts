import { expect, type Page } from '@playwright/test';
import { TelosCamera } from '@aetheris/three-telos';

export async function worldPixel(page: Page, point: readonly number[]) {
  const canvas = page.locator('[data-testid="viewport"] canvas');
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"camera"/);
  const state = JSON.parse((await canvas.getAttribute('data-surface-inspection'))!).camera;
  const rect = (await canvas.boundingBox())!;
  const camera = new TelosCamera();
  camera.mode = state.mode;
  camera.span = state.span;
  camera.position.fromArray(state.position);
  camera.target.fromArray(state.target);
  camera.up.fromArray(state.up);
  camera.resize(rect.width, rect.height);
  const pixel = camera.project(point);
  return [rect.x + pixel[0], rect.y + pixel[1]] as const;
}

export async function clickWorld(page: Page, point: readonly number[]) {
  await page.mouse.click(...await worldPixel(page, point));
}
