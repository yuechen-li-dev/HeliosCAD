import { expect, test, type Page } from '@playwright/test';
import { clickWorld } from './clickWorld';

test.use({ launchOptions: { args: ['--enable-gpu'] } });

async function openPlate(page: Page, url = '/') {
  await page.goto(url);
  await page.getByRole('button', { name: 'Open Mounting plate', exact: true }).click();
  await page.mouse.move(10, 10);
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 90_000 });
  return page.locator('[data-testid="viewport"] canvas');
}

test('traced bracket shows the field before the foot is picked for drilling', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Simple bracket', exact: true }).click();
  await page.mouse.move(10, 10);
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 90_000 });
  test.skip(!await page.evaluate(async () => !!await navigator.gpu?.requestAdapter()), 'WebGPU required');
  const canvas = page.locator('[data-testid="viewport"] canvas');
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"deferredMesh":true,"bodyTriangles":0,.*"visibleMeshes":0,"visibleFields":1/);
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await clickWorld(page, [16, -10, 3]);
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"deferredMesh":false,"bodyTriangles":[1-9].*"visibleFields":1/);
  await expect(page.getByRole('button', { name: 'Add hole on selected face', exact: true })).toBeEnabled();
});

test('changing bracket width reuses the live WebGPU pipeline and updates pick geometry', async ({ page }) => {
  await page.addInitScript(() => {
    if (!globalThis.GPUDevice) return;
    const original = GPUDevice.prototype.createRenderPipeline;
    GPUDevice.prototype.createRenderPipeline = function (descriptor) {
      const pipeline = original.call(this, descriptor);
      if (/^\["[a-f0-9]{64}",/.test(descriptor.label ?? '')) {
        const root = document.documentElement;
        root.dataset.fieldPipelines = String(Number(root.dataset.fieldPipelines ?? 0) + 1);
      }
      return pipeline;
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Simple bracket', exact: true }).click();
  await page.mouse.move(10, 10);
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 90_000 });
  test.skip(!await page.evaluate(async () => !!await navigator.gpu?.requestAdapter()), 'WebGPU required');
  const canvas = page.locator('[data-testid="viewport"] canvas');
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"visibleFields":1/);
  await expect(page.locator('html')).toHaveAttribute('data-field-pipelines', '1');
  await page.getByRole('tab', { name: /^Parameters/ }).click();
  const width = page.getByLabel('Parameter width', { exact: true }).locator('input').first();
  await width.fill('26');
  await width.press('Enter');
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"visibleFields":1.*"target":\[15,-13,20\]/);
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await clickWorld(page, [16, -23, 3]);
  await expect(page.getByRole('button', { name: 'Add hole on selected face', exact: true })).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute('data-field-pipelines', '1');
});

test('field display draws the bore before picking, then resolves the original face and edge', async ({ page }) => {
  const canvas = await openPlate(page);
  test.skip(!await page.evaluate(async () => !!await navigator.gpu?.requestAdapter()), 'WebGPU required');
  // Twelve box edges and two bore rims. The periodic wall seam has no crease.
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"deferredMesh":true,"bodyTriangles":0,.*"visibleMeshes":0,"visibleFields":1,"visibleEdges":14\b/);
  await clickWorld(page, [10, 0, 8]);
  await expect(canvas).toHaveAttribute('data-surface-inspection-pick', /"faceId":"face:2"/);
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"deferredMesh":false,"bodyTriangles":[1-9].*"visibleFields":1/);
  await page.getByRole('button', { name: 'Edges', exact: true }).click();
  await clickWorld(page, [25, 0, 8]);
  await expect(canvas).toHaveAttribute('data-surface-inspection-pick', /"edgeId":"edge:/);
  await page.getByText('Surface / trim inspection', { exact: true }).click();
  await page.getByLabel('Surface inspection view').selectOption('patches');
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"usesFieldProxy":true,"visibleMeshes":7,"visibleFields":0/);
});

test('a rejected field shader automatically requests the real fallback surface', async ({ page }) => {
  await page.addInitScript(() => {
    if (!globalThis.GPUDevice) return;
    const original = GPUDevice.prototype.createShaderModule;
    GPUDevice.prototype.createShaderModule = function (desc) {
      return original.call(this, desc.code.includes('frag_depth') && /^[0-9a-f]{64}$/.test(desc.label ?? '')
        ? { ...desc, code: 'invalid field for fallback test' } : desc);
    };
  });
  const canvas = await openPlate(page);
  test.skip(!await page.evaluate(async () => !!await navigator.gpu?.requestAdapter()), 'WebGPU required');
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"deferredMesh":false,"bodyTriangles":[1-9].*"visibleMeshes":1,"visibleFields":0/);
  await clickWorld(page, [10, 0, 8]);
  await expect(canvas).toHaveAttribute('data-surface-inspection-pick', /"faceId":"face:2"/);
});

test('WebGL can open and pick a part compiled for deferred display', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('helios.viewport.renderer', 'webgl'));
  const canvas = await openPlate(page, '/?display=field');
  await expect(page.locator('.viewport-fallback canvas')).toBeVisible();
  await expect(canvas).toHaveAttribute('data-surface-inspection', /"camera"/);
  await clickWorld(page, [10, 0, 8]);
  await expect(page.getByRole('button', { name: 'Add hole on selected face', exact: true })).toBeVisible();
});
