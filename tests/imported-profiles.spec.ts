import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { kernel } from '../src/test/kernel';
import { apply, clickWorld, leaveOutIfRefused, save } from './stepEditHelpers';

// Export in a separate session. The browser receives only the neutral file.
async function loadStep(page: Page, folder: string, sourceName: string) {
  const cad = await kernel();
  const source = await readFile('fixtures/showcase/' + folder + '/' + sourceName, 'utf8');
  const { model, diagnostics } = await cad.compile(source, { sourceName });
  if (!model) throw new Error(JSON.stringify(diagnostics));
  const [step] = await model.exportArtifacts(['step']);
  await model.dispose();
  await page.goto('/local');
  await expect(page.locator('.status-ready')).toContainText('Ready', { timeout: 120_000 });
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({
    name: folder + '.step', mimeType: 'application/step', buffer: Buffer.from(step.bytes),
  });
  await page.getByRole('tab', { name: 'Graph', exact: true }).click();
  await expect(page.getByRole('button', { name: /Edit boss ·/ })).toBeEnabled({ timeout: 60000 });
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await page.getByRole('button', { name: 'Faces', exact: true }).click();
}

test('Machined block STEP · edit a picked pocket and relocate its bored pad', async ({page}) => {
  await loadStep(page, 'machined-block', '03-machined-block.firmament');
  await clickWorld(page, [10,0,8]);
  await page.getByRole('button', { name: 'Edit pocket…', exact: true }).click();
  const panel = page.locator('.offset-panel');
  await expect(panel.getByLabel('Depth (mm)')).toHaveValue('4');
  await panel.getByLabel('Depth (mm)').fill('12');
  await expect(panel.getByRole('alert')).toContainText('floor');
  await panel.getByLabel('Depth (mm)').fill('6');
  await panel.getByLabel('Width X (mm)').fill('22');
  await panel.getByLabel('Length Y (mm)').fill('17');
  await panel.getByLabel('Corner radius (mm)').fill('9');
  await expect(panel.getByRole('alert')).toContainText('radius');
  await panel.getByLabel('Corner radius (mm)').fill('3');
  await panel.getByLabel('Center X (mm)').fill('8');
  await panel.getByLabel('Center Y (mm)').fill('1');
  await apply(page);
  await page.getByRole('button', { name: /Edit boss ·/ }).click();
  await panel.getByLabel('Height (mm)').fill('9');
  await panel.getByLabel('Width X (mm)').fill('16');
  await panel.getByLabel('Length Y (mm)').fill('18');
  await panel.getByLabel('Center X (mm)').fill('-18');
  await panel.getByLabel('Center Y (mm)').fill('-2');
  await apply(page);
  await page.getByRole('button', { name: 'Iso', exact: true }).click();
  await page.screenshot({path:test.info().outputPath('block.png')});
  await save(page, 'edited-block');
  await page.getByRole('button', { name: /Edit pocket · X 8/ }).click();
  await expect(panel.getByLabel('Corner radius (mm)')).toHaveValue('3');
});

test('Bearing mount STEP · resize hub and pocket, keep other pocket and reject breakouts', async ({page}) => {
  await loadStep(page, 'bearing-mount', 'showcase-bearing-mount.firmament');
  await expect(page.getByRole('button', { name: /Edit pocket ·/ })).toHaveCount(2);
  await clickWorld(page, [16,0,28]);
  await page.getByRole('button', { name: 'Edit boss…', exact: true }).click();
  const panel = page.locator('.offset-panel');
  await expect(panel).toContainText('through bore');
  await expect(panel.getByLabel('Diameter (mm)')).toHaveValue('44');
  await panel.getByLabel('Diameter (mm)').fill('48');
  await leaveOutIfRefused(page);
  await panel.getByLabel('Center Y (mm)').fill('2');
  await panel.getByLabel('Height (mm)').focus();
  await page.getByRole('button', { name: 'Iso', exact: true }).click();
  const handle = page.getByRole('button', { name: 'Drag face to resize' });
  await expect(handle).toHaveAttribute('title', /along the arrow/);
  await handle.hover();
  const pos = (await handle.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(pos.x+pos.width/2,pos.y+pos.height/2-18,{ steps: 4 });
  await page.mouse.up();
  expect(Number(await panel.getByLabel('Height (mm)').inputValue())).toBeGreaterThan(14);
  await panel.getByLabel('Height (mm)').fill('17');
  await expect(panel.getByRole('button', { name: 'Apply' })).toBeEnabled();
  await page.screenshot({path:test.info().outputPath('hub.png')});
  await apply(page);
  await page.getByRole('button', { name: /Edit pocket · X -35/ }).click();
  await panel.getByLabel('Center X (mm)').fill('-20');
  await expect(panel.getByRole('alert')).toContainText('nearby');
  await expect(panel.getByRole('button', { name:'Apply' })).toBeDisabled();
  await panel.getByLabel('Center X (mm)').fill('-36');
  await panel.getByLabel('Depth (mm)').fill('7');
  await panel.getByLabel('Width X (mm)').fill('17');
  await panel.getByLabel('Length Y (mm)').fill('38');
  await panel.getByLabel('Corner radius (mm)').fill('5');
  await expect(panel.getByRole('button', { name:'Apply' })).toBeEnabled();
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await expect(page.getByRole('button',{name:'Drag face to resize'})).toContainText('Corner radius 5 mm');
  await page.screenshot({path:test.info().outputPath('pocket.png')});
  await apply(page);
  await save(page, 'edited-mount');
  await page.getByRole('button', { name:'Undo', exact:true }).click();
  await expect(page.getByRole('button', { name: /Edit pocket · X -35/ })).toBeEnabled();
  await save(page, 'mount-undo');
});

for (const mount of [false, true]) {
  const part = mount ? 'mount' : 'block';
  test('D5a · remove a pocket, then compare both boss choices on the ' + part, async ({page}) => {
    if (mount) await loadStep(page, 'bearing-mount', 'showcase-bearing-mount.firmament');
    else await loadStep(page, 'machined-block', '03-machined-block.firmament');
    const panel = page.locator('.offset-panel');
    const confirm = panel.getByRole('button', { name: 'Apply', exact: true });
    const undo = page.getByRole('button', {name: 'Undo', exact: true});
    const boss = page.getByRole('button', { name: /Edit boss ·/ });
    const pockets = page.getByRole('button', { name: /Edit pocket ·/ });
    await clickWorld(page, mount ? [-35,0,8] : [10,0,8]);
    await page.getByRole('button', { name: 'Edit pocket…', exact: true }).click();
    await panel.getByRole('button', {name: 'Remove pocket…'}).click();
    if (mount) await leaveOutIfRefused(page);
    await apply(page);
    await expect(pockets).toHaveCount(mount ? 1 : 0);
    if (mount) await expect(pockets).toContainText('X 35');
    await save(page, part + '-no-pocket');
    await undo.click();
    await expect(pockets).toHaveCount(mount ? 2 : 1);

    for (const action of ['Keep', 'Fill']) {
      await boss.click();
      await panel.getByRole('button', {name: 'Remove boss…'}).click();
      await expect(confirm).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Drag face to resize' })).toHaveCount(0);
      await panel.getByRole('radio', {name: action === 'Keep' ? /Fill bore/ : /Keep bore/}).check();
      if (mount) await leaveOutIfRefused(page);
      await expect(confirm).toBeEnabled();
      await panel.getByRole('radio', {name: new RegExp(action + ' bore')}).check();
      if (mount) await leaveOutIfRefused(page);
      await expect(confirm).toBeEnabled();
      await page.getByRole('button', { name: 'Iso', exact: true }).click();
      await page.screenshot({path:test.info().outputPath(part + '-' + action + '.png')});
      await apply(page);
      await expect(boss).toHaveCount(0);
      await expect(pockets).toHaveCount(mount ? 2 : 1);
      await save(page, part + '-' + action);
      await undo.click();
      await expect(boss).toBeEnabled();
    }
  });
}

for (const mount of [false, true]) {
  const part = mount ? 'mount' : 'block';
  test('D5b · remove, replace and reimport the ' + part + ' rim', async ({page, context}) => {
    if (mount) await loadStep(page, 'bearing-mount', 'showcase-bearing-mount.firmament');
    else await loadStep(page, 'machined-block', '03-machined-block.firmament');
    const panel = page.locator('.offset-panel');
    const button = (name: string) => panel.getByRole('button', { name, exact: true });
    const rim = page.getByRole('button', { name: /Edit chamfer · rim 1 mm/ });
    await expect(rim).toHaveCount(1);
    await clickWorld(page, mount ? [0,-44.5,13.5] : [0,-21.5,11.5]);
    await page.getByRole('button', { name: 'Edit chamfer…', exact: true }).click();
    await expect(panel).toContainText('4 connected faces');
    await expect(button('Apply')).toBeDisabled();
    await button('Remove').click();
    if (mount) await leaveOutIfRefused(page);
    await apply(page);
    await expect(rim).toHaveCount(0);
    await save(page, part + '-sharp');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await rim.click();
    await button('Fillet').click();
    await panel.getByLabel('Radius (mm)').fill('20');
    await expect(panel.getByRole('alert')).toContainText(/Reduce|clearance/);
    await expect(button('Apply')).toBeDisabled();
    await panel.getByLabel('Radius (mm)').fill('2');
    if (mount) await leaveOutIfRefused(page);
    await expect(button('Apply')).toBeEnabled();
    await page.getByRole('button', { name: 'Iso', exact: true }).click();
    // Wait for the isometric camera so the capture shows the new round in profile.
    await expect.poll(async () => {
      const canvas = page.locator('[data-testid="viewport"] canvas');
      const { position, target } = JSON.parse((await canvas.getAttribute('data-surface-inspection'))!).camera;
      return Math.abs(position[0] - target[0]);
    }).toBeGreaterThan(1);
    await page.screenshot({path:test.info().outputPath(part + '-round.png')});
    await apply(page);
    const neutral = await save(page, part + '-round');
    await page.getByRole('button', { name: /Edit fillet · rim 2 mm/ }).click();
    await panel.getByLabel('Radius (mm)').fill('1');
    await apply(page);
    await save(page, part + '-smaller');

    // A fresh workspace has no knowledge of the generating features.
    const reopened = await context.newPage();
    await reopened.goto('/local');
    await expect(reopened.locator('.status-ready')).toContainText('Ready', {timeout: 120000});
    await reopened.getByRole('banner').locator('input[type=file]').setInputFiles({
      name: 'round.step', mimeType: 'application/step', buffer: Buffer.from(neutral),
    });
    await reopened.getByRole('tab', { name: 'Graph', exact: true }).click();
    const round = reopened.getByRole('button', { name: /Edit fillet · rim 2 mm/ });
    await round.click();
    const editor = reopened.locator('.offset-panel');
    await editor.getByRole('button',{name:'Remove',exact:true}).click();
    await apply(reopened);
    await save(reopened, part + '-unround');
    await reopened.getByRole('button',{name:'Undo',exact:true}).click();
    await round.click();
    await editor.getByRole('button',{name:'Chamfer',exact:true}).click();
    await editor.getByLabel('Distance (mm)').fill('1.5');
    await apply(reopened);
    await save(reopened, part + '-bevel');
    await reopened.close();
  });
}

for (const mount of [false, true]) {
  const part = mount ? 'mount' : 'block';
  test('D5c · pick, round and reimport the ' + part + ' bore', async ({page, context}) => {
    if (mount) await loadStep(page, 'bearing-mount', 'showcase-bearing-mount.firmament');
    else await loadStep(page, 'machined-block', '03-machined-block.firmament');
    const panel = page.locator('.offset-panel');
    await page.getByRole('button', { name: 'Edges', exact: true }).click();
    await clickWorld(page, mount ? [0,-11,28] : [-16,-3,18]);
    await page.getByRole('button', { name: 'Fillet hole entry', exact: true }).click();
    await panel.getByLabel('Radius (mm)').fill('15');
    await expect(panel.getByRole('alert')).toContainText('straight wall');
    await expect(panel.getByRole('button',{name:'Apply'})).toBeDisabled();
    await panel.getByLabel('Radius (mm)').fill('1');
    if (mount) await leaveOutIfRefused(page);
    await expect(panel.getByRole('button',{name:'Apply'})).toBeEnabled();
    await page.screenshot({path: test.info().outputPath(part + '-entry-preview.png')});
    await apply(page);
    const neutral = await save(page, part + '-entry');
    const list = page.locator('details').filter({hasText:'Circular rims and hole entries'});
    await list.locator('summary').click();
    const entry = mount ? /hole entry Ø22 .*Z 28/ : /hole entry Ø6 .*Z 18/;
    await list.getByRole('button',{name:entry}).click();
    await panel.getByRole('button',{name:'Chamfer',exact:true}).click();
    await panel.getByLabel('Distance (mm)').fill('0.75');
    await apply(page);
    await save(page, part + '-entry-bevel');
    if (mount) {
      await page.getByRole('button', { name: 'Top', exact: true }).click();
      await page.getByRole('button', { name: 'Edges', exact: true }).click();
      await clickWorld(page, [-13.2, -17.6, 28]);
      await page.getByRole('button', { name: 'Fillet circular rim', exact: true }).click();
      await panel.getByLabel('Radius (mm)').fill('1.5');
      await apply(page);
      await save(page, 'mount-both');
      await page.getByRole('button', { name: 'Iso', exact: true }).click();
      await page.screenshot({path: test.info().outputPath('mount-both.png')});
    }

    const fresh = await context.newPage();
    await fresh.goto('/local');
    await expect(fresh.locator('.status-ready')).toContainText('Ready',{timeout:120000});
    await fresh.getByRole('banner').locator('input[type=file]').setInputFiles({
      name: 'entry.step', mimeType: 'application/step', buffer: Buffer.from(neutral),
    });
    await fresh.getByRole('tab',{name:'Graph',exact:true}).click();
    await fresh.getByText(/Circular rims and hole entries/).click();
    await fresh.getByRole('button',{name:entry}).click();
    await fresh.locator('.offset-panel').getByRole('button',{name:'Remove',exact:true}).click();
    await apply(fresh);
    await save(fresh, part + '-entry-restored');
    await fresh.close();
  });
}

test('D6 · pick one counterbore and revise all four on a neutral mount', async ({page,context}) => {
  await loadStep(page, 'bearing-mount', 'showcase-bearing-mount.firmament');
  const pattern = page.getByRole('button', {name:/Edit hole pattern · 2 × 2/});
  await expect(pattern).toHaveCount(1);
  await clickWorld(page, [-48.6, -33, 7.5]);
  await expect(page.getByRole('button',{name:'Edit hole…',exact:true})).toBeEnabled();
  await page.getByRole('button', {name:'Edit pattern · 4 holes…'}).click();
  const panel = page.locator('.offset-panel');
  const confirm = panel.getByRole('button', {name:'Apply'});
  const pitch = panel.getByLabel('Pitch X (mm)');
  await expect(pitch).toHaveValue('106');
  await expect(panel.getByLabel('Pitch Y (mm)')).toHaveValue('66');
  await pitch.fill('120');
  await expect(panel.getByRole('alert')).toContainText('Hole 1');
  await expect(confirm).toBeDisabled();
  await pitch.fill('104');
  await panel.getByLabel('Pitch Y (mm)').fill('64');
  await panel.getByLabel('Shaft diameter (mm)').fill('7');
  await panel.getByLabel('Counterbore diameter (mm)').fill('12');
  await panel.getByLabel('Counterbore depth (mm)').fill('6');
  await leaveOutIfRefused(page);
  await expect(confirm).toBeEnabled();
  await page.screenshot({path:test.info().outputPath('mount-pattern.png')});
  await apply(page);
  const neutral = await save(page,'mount-pattern');
  await pattern.click();
  await expect(pitch).toHaveValue('104');
  await panel.getByLabel('Center Y (mm)').fill('1');
  await apply(page);
  await save(page,'mount-shift');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await save(page,'mount-pattern-undo');
  const fresh = await context.newPage();
  await fresh.goto('/local');
  await expect(fresh.locator('.status-ready')).toContainText('Ready',{timeout:120000});
  await fresh.getByRole('banner').locator('input[type=file]').setInputFiles({
    name:'revised.step',mimeType:'application/step',buffer:Buffer.from(neutral),
  });
  await fresh.getByRole('tab',{name:'Graph',exact:true}).click();
  await fresh.getByRole('button',{name:/Edit hole pattern · 2 × 2/}).click();
  await expect(fresh.getByLabel('Counterbore depth (mm)')).toHaveValue('6');
  await expect(fresh.getByLabel('Pitch X (mm)')).toHaveValue('104');
  await fresh.close();
});

test('D6 · choose both pockets explicitly and keep the original hole pattern', async ({page}) => {
  await loadStep(page, 'bearing-mount', 'showcase-bearing-mount.firmament');
  await clickWorld(page, [-35,0,8]);
  await expect(page.getByRole('button',{name:'Edit pocket…',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Edit pattern · 2 pockets…'}).click();
  const panel = page.locator('.offset-panel');
  await expect(panel.getByLabel('Pitch X (mm)')).toHaveValue('70');
  await panel.getByLabel('Pitch X (mm)').fill('56');
  await expect(panel.getByRole('alert')).toContainText('nearby feature');
  await panel.getByLabel('Pitch X (mm)').fill('72');
  await panel.getByLabel('Depth (mm)').fill('7');
  await leaveOutIfRefused(page);
  await expect(panel.getByRole('button',{name:'Apply'})).toBeEnabled();
  await page.screenshot({path:test.info().outputPath('pocket-pattern.png')});
  await apply(page);
  await save(page, 'pocket-pattern');
  await expect(page.getByRole('button',{name:/Edit hole pattern · 2 × 2/})).toBeEnabled();
  await page.getByRole('button',{name:/Edit pocket pattern · 2 × 1/}).click();
  await expect(panel.getByLabel('Pitch X (mm)')).toHaveValue('72');
  await expect(panel.getByLabel('Depth (mm)')).toHaveValue('7');
});

test('Move a face that is not an end of the part, and leave out only what contradicts it', async ({page}) => {
  await loadStep(page, 'bearing-mount', 'showcase-bearing-mount.firmament');
  await clickWorld(page, [-55, 20, 14]); // the plate's top, around the hub and both pockets
  await page.getByRole('button', { name: 'Move face…', exact: true }).click();
  const panel = page.locator('.offset-panel');
  await expect(panel).toContainText('rounds on it go along');
  await panel.getByLabel('Offset (mm)').fill('-40');
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await panel.getByLabel('Offset (mm)').fill('1.5');
  const ready = panel.getByRole('button', { name: 'Apply', exact: true }); const release = panel.getByRole('button', { name: /^Leave out .*#\d+/ });
  for (let i = 0; i < 6; i++) {
    await expect(async () => expect(await release.isVisible() || await ready.isEnabled()).toBe(true)).toPass({ timeout: 60_000 });
    if (await ready.isEnabled()) break;
    await release.click();
    await expect(release).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Iso', exact: true }).click();
  await page.screenshot({path:test.info().outputPath('moved-deck.png')});
  await apply(page);
  const text = await save(page, 'moved-deck');
  expect(text).toMatch(/_TOLERANCE|DIMENSIONAL_SIZE|DATUM/);
});
