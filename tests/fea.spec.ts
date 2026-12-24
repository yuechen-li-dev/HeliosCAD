import { test, expect } from '@playwright/test';

for (const [sample,stress,motion] of [['beam','8.3034','0.062599'],['plate','21.585','0.11538']] as const) {
  test('FEA contours show the solved peak and motion · '+sample, async ({page},info)=>{
    test.setTimeout(240_000);
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto('/');
    await page.getByRole('button',{name:'Open Machined block',exact:true}).click();
    const open=page.getByRole('button',{name:'FEA',exact:true});
    await expect(open).toBeEnabled({timeout:90000});
    await open.click();
    const workspace=page.getByRole('dialog',{name:'FEA workspace'});
    const study=workspace.getByRole('combobox');
    await study.selectOption(sample);
    const run=workspace.getByRole('button',{name:'Run analysis'});
    await run.click();
    await expect(workspace.getByRole('status')).not.toHaveText('Solving…',{timeout:160000});
    await expect(workspace.locator('.fea-stats')).toContainText(stress+' MPa');
    await expect(workspace.locator('.fea-stats')).toContainText(motion+' mm');
    const canvas=workspace.locator('canvas');
    await expect(canvas).toBeVisible();
    await canvas.click();
    await expect(workspace.locator('.fea-probe')).toContainText('Nearest sample');
    await workspace.getByRole('button',{name:'Locate peak'}).click();
    await expect(workspace.locator('.fea-probe')).toContainText(stress+' MPa');
    await page.screenshot({path:info.outputPath(sample+'-stress.png')});
    await workspace.getByRole('button',{name:'Total displacement'}).click();
    await workspace.getByRole('button',{name:/Deform/}).click();
    await expect(workspace.locator('.fea-key')).toContainText('exaggerated');
    await page.screenshot({path:info.outputPath(sample+'-motion.png')});
    await workspace.getByRole('button',{name:'Edit study'}).click();
    const input=workspace.getByLabel('Study source');
    await input.fill((await input.inputValue()).replace('face(+X)','face(-X)'));
    await expect(canvas).toHaveCount(0);
    await run.click();
    await expect(workspace.getByRole('alert')).toBeVisible({timeout:30000});
    await expect(canvas).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('FEA drafts an editable study for a local plate and uses its actual load',async ({page})=>{
  test.setTimeout(180_000);
  await page.goto('/');
  await page.getByRole('button',{name:'Open Machined block',exact:true}).click();
  const open=page.getByRole('button',{name:'FEA',exact:true});
  await expect(open).toBeEnabled({timeout:90000});
  await page.getByRole('banner').locator('input[type=file]').setInputFiles('../Aetheris/fixtures/Canonical/Learn/01-plate.firmament');
  await expect(page.locator('.workspace-identity strong')).toHaveText('Plate');
  await open.click();
  const workspace=page.getByRole('dialog',{name:'FEA workspace'});
  const source=workspace.getByLabel('Study source');
  await expect(source).toHaveValue(/Analysis LinearElastic LoadCase/);
  const study=await source.inputValue();
  expect(study).toContain('stock.face(-X)');
  await source.fill(study.replace('-10N','-22N'));
  await workspace.getByRole('button',{name:'Run analysis'}).click();
  await expect(workspace.getByRole('status')).not.toHaveText('Solving…',{timeout:120000});
  await expect(workspace.getByRole('alert')).toHaveCount(0);
  await expect(workspace.locator('dl')).toContainText('0, 0, -22 N');
  await expect(workspace.getByRole('button',{name:'Deform',exact:false})).toBeEnabled();
  await workspace.getByRole('button',{name:'← Design'}).click();
  await expect(page.locator('.workspace-identity strong')).toHaveText('Plate');
});
