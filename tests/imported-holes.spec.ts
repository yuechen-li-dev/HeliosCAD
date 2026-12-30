import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { TelosCamera } from '@aetheris/three-telos';

async function clickWorld(page: Page, point: readonly number[]) {
  const canvas = page.locator('[data-testid="viewport"] canvas');
  const state = JSON.parse((await canvas.getAttribute('data-surface-inspection'))!).camera;
  const rect = (await canvas.boundingBox())!; const camera = new TelosCamera();
  camera.mode = state.mode; camera.span = state.span; camera.position.fromArray(state.position);
  camera.target.fromArray(state.target); camera.up.fromArray(state.up); camera.resize(rect.width, rect.height);
  const pixel = camera.project(point); await page.mouse.click(rect.x + pixel[0], rect.y + pixel[1]);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles('fixtures/cam/Plate-A.step');
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await expect(page.getByRole('button', { name: /Edit Ø6 · X -19/ })).toBeEnabled({ timeout: 45000 });
  await expect(page.getByRole('button', { name: /Edit counterbore Ø6/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit countersink Ø6/ })).toBeVisible();
  await page.getByRole('button', { name: 'Top', exact: true }).click();
});

async function apply(page: Page) {
  const panel = page.locator('.authoring-panel');
  await expect(panel.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.status-ready')).toContainText('Ready');
}

async function save(page: Page, name: string) {
  await page.getByRole('button', { name: 'Export ▾', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected format', exact: true }).click();
  const path = test.info().outputPath(name + '.step');
  await (await download).saveAs(path);
  const text = await readFile(path, 'utf8');
  expect(text).toMatch(/ORIENTED_EDGE\('',\s*\*,\s*\*,/);
  return text;
}

test('move the plain bore to the Plate B position and export STEP', async ({ page }) => {
  await page.getByRole('button', { name: /Edit Ø6 · X -19/ }).click();
  await expect(page.locator('.authoring-panel')).toContainText('Minimum wall at openings · 12 mm');
  await page.getByLabel('Center X (mm)').fill('-11');
  await expect(page.locator('.authoring-panel')).toContainText('Minimum wall at openings after edit · 6.866 mm');
  await apply(page);
  const step = await save(page, 'ui-move');
  expect(step).toContain('(-11,5,');
  expect(step).not.toContain('(-19,5,');
  await page.getByRole('button', { name: /Edit Ø6 · X -11/ }).click();
  await page.getByLabel('Diameter (mm)', { exact: true }).fill('8');
  await apply(page);
  await page.getByRole('button', { name: /Edit Ø8 · X -11/ }).click();
  await page.locator('.authoring-panel').getByText('Remove hole…').click();
  await apply(page);
  expect((await save(page, 'ui-refill')).match(/=CYLINDRICAL_SURFACE/g)).toHaveLength(3);
});

test('resize, then drill a second hole without breaking into the countersink', async ({ page }) => {
  await page.getByRole('button', { name: /Edit Ø6 · X -19/ }).click();
  await page.getByLabel('Diameter (mm)', { exact: true }).fill('8');
  await apply(page);
  await page.getByRole('button', { name: 'Add through hole…' }).click();
  await clickWorld(page, [-18, -10, 9]);
  await page.getByLabel('Center X (mm)').fill('20');
  await page.getByLabel('Center Y (mm)').fill('5');
  await expect(page.locator('.authoring-panel [role=alert]')).toBeVisible();
  await expect(page.locator('.authoring-panel .primary')).toBeDisabled();
  await page.getByLabel('Center X (mm)').fill('-18');
  await page.getByLabel('Center Y (mm)').fill('-10');
  await apply(page);
  const step = await save(page, 'ui-drill');
  expect(step.match(/=CYLINDRICAL_SURFACE/g)).toHaveLength(5);
  expect(step).toContain("MEASURE_REPRESENTATION_ITEM('diameter',8,");
  expect(step).toContain('(-18,-10,');
  await page.getByRole('button', { name: /Edit Ø6 · X -18/ }).click();
  await page.locator('.authoring-panel').getByText('Remove hole…').click();
  await apply(page);
  await expect(page.getByRole('button', { name: /Edit Ø6 · X -18/ })).toHaveCount(0);
});

test('remove the plain bore and undo the transaction', async ({ page }) => {
  await page.getByRole('button', { name: /Edit Ø6 · X -19/ }).click();
  await page.locator('.authoring-panel').getByText('Remove hole…').click();
  await apply(page);
  expect((await save(page, 'ui-fill')).match(/=CYLINDRICAL_SURFACE/g)).toHaveLength(3);
  await expect(page.getByRole('button', { name: /Edit Ø6 · X -19/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.status-ready')).toContainText('Ready');
  expect((await save(page, 'ui-undo')).match(/=CYLINDRICAL_SURFACE/g)).toHaveLength(4);
});

test('pick the shaft in the viewport and reject a breakout', async ({ page }) => {
  await page.getByRole('button', { name: 'Iso', exact: true }).click();
  await page.getByRole('button', { name: 'Faces', exact: true }).click();
  // Aim through the top center in an oblique view. The first hit must be the far wall.
  await expect.poll(async () => {
    const state = await page.locator('[data-testid="viewport"] canvas').getAttribute('data-surface-inspection');
    return Math.abs(JSON.parse(state!).camera.position[0]);
  }).toBeGreaterThan(20);
  await clickWorld(page, [-19, 5, 9]);
  await page.getByRole('button', { name: 'Edit hole…', exact: true }).click({ timeout: 5000 });
  await page.getByLabel('Center X (mm)').fill('33');
  await expect(page.locator('.authoring-panel [role=alert]')).toBeVisible();
  await expect(page.locator('.authoring-panel .primary')).toBeDisabled();
});

test('start from a face pick, add a hole, then move it on the same face', async ({ page }) => {
  await page.getByRole('button', { name: 'Faces', exact: true }).click();
  await clickWorld(page, [-19, -10, 9]);
  await page.getByRole('button', { name: 'Drill here…' }).click({ timeout: 8000 });
  await clickWorld(page, [-19, -10, 9]);
  await page.getByLabel('Center X (mm)').fill('-19');
  await page.getByLabel('Center Y (mm)').fill('-10');
  await apply(page);
  await page.getByRole('button', { name: /Edit Ø6 · X -19 · Y -10/ }).click({ timeout: 8000 });
  await page.getByLabel('Center X (mm)').fill('-22');
  await apply(page);
  const step = await save(page, 'ui-new');
  expect(step).toContain('(-22,-10,');
  expect(step.match(/=CYLINDRICAL_SURFACE/g)).toHaveLength(5);
});

test('drill from the front and keep that support for a second edit', async ({ page }) => {
  await page.getByRole('button', { name: 'Front', exact: true }).click();
  await page.getByRole('button', { name: 'Add through hole…' }).click();
  await clickWorld(page, [-27, -20, 3]);
  await page.getByLabel('Center Z (mm)').fill('3.5', { timeout: 8000 });
  await page.getByLabel('Center X (mm)').fill('-27');
  await apply(page);
  await page.getByRole('button', { name: /Edit Ø6 · X -27 · Z 3.5/ }).click({ timeout: 8000 });
  await page.getByLabel('Diameter (mm)', { exact: true }).fill('5');
  await apply(page);
  const step = await save(page, 'ui-side');
  expect(step).toContain("MEASURE_REPRESENTATION_ITEM('depth',40,");
  expect(step).toContain("MEASURE_REPRESENTATION_ITEM('diameter',5,");
});

test('D3 move and resize the original counterbore, then revise the countersink', async ({ page }) => {
  await page.getByRole('button', { name: 'Faces', exact: true }).click();
  // Pick the annular shoulder, then the cone. Neither hit is on a shaft.
  await clickWorld(page, [4, -5, 6]);
  await page.getByRole('button', { name: 'Edit hole…', exact: true }).click({ timeout: 8000 });
  await expect(page.getByLabel('Counterbore depth (mm)')).toHaveValue('3');
  await page.getByLabel('Center X (mm)').fill('3');
  await page.getByLabel('Counterbore diameter (mm)').fill('12');
  await page.getByLabel('Counterbore depth (mm)').fill('4');
  await apply(page);
  await clickWorld(page, [24.5, 5, 7.5]);
  await page.getByRole('button', { name: 'Edit hole…', exact: true }).click({ timeout: 8000 });
  await page.getByLabel('Countersink diameter (mm)').fill('10');
  await page.getByLabel('Included angle (°)').fill('82');
  await apply(page);
  await expect(page.locator('.step-inspection dt:has-text("Revised STEP") + dd')).toHaveText('Qualified');
  await expect(page.locator('.bottom-dock .badge.error')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('revised.png') });
  const step = await save(page, 'both');
  expect(step).toContain("MEASURE_REPRESENTATION_ITEM('counterbore depth',4,");
  expect(step).toContain("MEASURE_REPRESENTATION_ITEM('countersink diameter',10,");
});

test('D3 add, re-edit and fill a flat blind hole and reject floor breakout', async ({ page }) => {
  await page.getByRole('button', { name: 'Blind hole…', exact: true }).click();
  await clickWorld(page, [-18, -10, 9]);
  await page.getByLabel('Center X (mm)').fill('-18');
  await page.getByLabel('Center Y (mm)').fill('-10');
  await expect(page.locator('.authoring-panel').getByRole('combobox', { name: 'End', exact: true })).toHaveValue('blind');
  await page.getByLabel('Blind depth (mm)').fill('11');
  await expect(page.locator('.authoring-panel [role=alert]')).toContainText('floor');
  await expect(page.locator('.authoring-panel .primary')).toBeDisabled();
  await page.getByLabel('Blind depth (mm)').fill('7');
  await apply(page);
  await page.getByRole('button', { name: /Edit blind hole Ø6/ }).click({ timeout: 10000 });
  await page.getByLabel('Blind depth (mm)').fill('6');
  await apply(page);
  await save(page, 'blind');
  await page.getByRole('button', { name: /Edit blind hole Ø6/ }).click();
  await page.locator('.authoring-panel').getByText('Remove hole…').click();
  await apply(page);
  await save(page, 'restored');
});

test('D3 fill the original stepped and conical holes, then drill a blind countersink', async ({ page }) => {
  for (const family of ['counterbore', 'countersink']) {
    await page.getByRole('button', { name: new RegExp('Edit ' + family + ' Ø6') }).click({ timeout: 10000 });
    await page.locator('.authoring-panel').getByText('Remove hole…').click();
    await apply(page);
  }
  await save(page, 'plain');
  await page.locator('button[data-command=countersink]').click();
  await clickWorld(page, [10, 0, 9]);
  await page.getByLabel('Center X (mm)').fill('10');
  await page.getByLabel('Center Y (mm)').fill('0');
  const panel = page.locator('.authoring-panel');
  await expect(panel.getByRole('combobox', { name: 'Hole type' })).toHaveValue('Countersink');
  await panel.getByRole('combobox', { name: 'End', exact: true }).selectOption('blind');
  await panel.getByLabel('Blind depth (mm)').fill('2');
  await expect(panel.getByRole('alert')).toContainText('shaft');
  await panel.getByLabel('Blind depth (mm)').fill('8');
  await apply(page);
  await save(page, 'sink');
});

test('D3 add a blind counterbore on the opposite face and keep its floor', async ({ page }) => {
  // View the underside through a 180-degree orbit about the horizontal screen axis.
  const canvas = page.locator('[data-testid="viewport"] canvas');
  const rect = (await canvas.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 + 262);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 - 262, { steps: 14 });
  await page.mouse.up();
  await expect.poll(async () => JSON.parse((await canvas.getAttribute('data-surface-inspection'))!).camera.position[2]).toBeLessThan(-2);
  const panel = page.locator('.authoring-panel');
  await page.getByRole('button', { name: 'Add through hole…' }).click();
  await clickWorld(page, [-18, -10, -2]);
  await panel.getByLabel('Center X (mm)').fill('-18', { timeout: 8000 });
  await panel.getByLabel('Center Y (mm)').fill('-10');
  await panel.getByLabel('Hole type').selectOption('Counterbore');
  await panel.getByRole('combobox', { name: 'End', exact: true }).selectOption('blind');
  await panel.getByLabel('Blind depth (mm)').fill('7');
  await apply(page);
  await save(page, 'back');
});

async function moveFace(page: Page, point: number[]) {
  await page.getByRole('button', { name: 'Faces', exact: true }).click();
  await clickWorld(page, point);
  await page.getByRole('button', { name: 'Move face…', exact: true }).click();
  return page.locator('.offset-panel');
}

test('D4 resize Plate A from the top by dragging and entering the finished size', async ({ page }) => {
  const panel = await moveFace(page, [-12, -12, 9]);
  await expect(panel.getByLabel('Finished size (mm)')).toHaveValue('11');
  await expect(panel).toContainText('Recesses (2)');
  const button = page.getByRole('button', { name: 'Drag face to resize' });
  await button.hover();
  const rect = (await button.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 - 23, { steps: 5 });
  await page.mouse.up();
  await expect(panel.getByLabel('Finished size (mm)')).toHaveValue('14');
  await expect(panel.getByRole('button', { name: 'Apply' })).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('drag.png') });
  await panel.getByLabel('Finished size (mm)').fill('3');
  await expect(panel.getByRole('alert')).toContainText('clear');
  await expect(panel.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await panel.getByLabel('Finished size (mm)').fill('13.25');
  await apply(page);
  await save(page, 'thick');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.status-ready')).toContainText('Ready');
  await save(page, 'undo-face');
});

test('D4 stop before a side breaks into a hole and offset inwards', async ({ page }) => {
  await page.getByRole('button', { name: 'Right', exact: true }).click();
  const panel = await moveFace(page, [34, 0, 3]);
  await expect(panel).toContainText('Minimum width 61 mm');
  await panel.getByRole('button', { name: 'Offset', exact: true }).click();
  await panel.getByLabel('Offset (mm)').fill('-8');
  await expect(panel.getByRole('alert')).toContainText('61 mm');
  await panel.getByLabel('Offset (mm)').fill('-5');
  await panel.getByLabel('Keep clear (mm)').fill('4');
  await expect(panel.getByRole('alert')).toContainText('64 mm');
  await panel.getByLabel('Keep clear (mm)').fill('2');
  await apply(page);
  await save(page, 'narrow');
});

test('D4 drag in isometric view, clamp at the reserved wall, cancel', async ({ page }) => {
  const panel = await moveFace(page, [-12, -12, 9]);
  await page.getByRole('button', { name: 'Iso', exact: true }).click();
  const handle = page.getByRole('button', { name: 'Drag face to resize' });
  await expect(handle).toHaveAttribute('title', /along the arrow/);
  await handle.hover();
  const [x, y, angle] = await handle.evaluate(el => {
    const r = el.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2, parseFloat(el.style.getPropertyValue('--angle'))];
  });
  await page.mouse.down();
  const drag = (d: number) => page.mouse.move(x + d * Math.cos(angle), y + d * Math.sin(angle), { steps: 5 });
  await drag(34);
  await expect(panel.getByRole('button', { name: 'Apply' })).toBeEnabled();
  expect(Number(await panel.getByLabel('Finished size (mm)').inputValue())).toBeGreaterThan(11);
  await page.screenshot({ path: test.info().outputPath('iso.png') });
  await drag(-200);
  await page.mouse.up();
  await expect(panel.getByLabel('Finished size (mm)')).toHaveValue('4');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await expect(handle).toHaveCount(0);
  await save(page, 'cancel-face');
});

test('D4 raise the face with a new blind hole and revise its depth again', async ({ page }) => {
  await page.getByRole('button', { name: 'Blind hole…', exact: true }).click();
  await clickWorld(page, [-18, -10, 9]);
  await page.getByLabel('Center X (mm)').fill('-18');
  await page.getByLabel('Center Y (mm)').fill('-10');
  await page.getByLabel('Blind depth (mm)').fill('6');
  await apply(page);
  const panel = await moveFace(page, [-10, -12, 9]);
  await expect(panel).toContainText('Blind holes (1)');
  await panel.getByLabel('Finished size (mm)').fill('13');
  await apply(page);
  await save(page, 'raised-blind');
  await page.getByRole('button', { name: /Edit blind hole Ø6/ }).click();
  await page.getByLabel('Blind depth (mm)').fill('7');
  await apply(page);
  await save(page, 'deeper-blind');
  await page.getByRole('button', { name: /Edit blind hole Ø6/ }).click();
  await page.getByLabel('Center X (mm)').fill('-16');
  await apply(page);
  await save(page, 'relocated-blind');
});

test('D4 resize after moving a through hole, then refine its position', async ({ page }) => {
  await page.getByRole('button', { name: /Edit Ø6 · X -19/ }).click();
  await page.getByLabel('Center X (mm)').fill('-11');
  await apply(page);
  const panel = await moveFace(page, [-10, -12, 9]);
  await panel.getByLabel('Finished size (mm)').fill('13');
  await apply(page);
  await page.getByRole('button', { name: /Edit Ø6 · X -11/ }).click();
  await page.getByLabel('Center X (mm)').fill('-15');
  await apply(page);
  await save(page, 'refined-position');
});
