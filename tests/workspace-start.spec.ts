import { expect, test, type Page } from '@playwright/test';

const button = (page:Page,name:string) => page.getByRole('button',{name,exact:true});
async function openFile(page:Page, action:string, path:string) {
  const picker=page.waitForEvent('filechooser');
  await button(page,action).click();
  await (await picker).setFiles(path);
}

test('FEA opens a local model, edits compiler fields and resumes the same results',async({page})=>{
  test.setTimeout(210_000);
  await page.goto('/');
  await button(page,'FEA').click();
  await openFile(page,'Open study or part…','../Aetheris/fixtures/Canonical/Learn/01-plate.firmament');
  const fea=page.getByRole('dialog',{name:'FEA workspace'});
  const vector=fea.getByLabel(/Force vector/);
  await expect(vector).toHaveValue('[0N, 0N, -10N]',{timeout:60_000});
  await vector.fill('[0N, 0N, -22N]');
  await fea.getByLabel('Grid · X, Y, Z').fill('[16, 8, 3]');
  await expect(fea.getByLabel('Study source')).toHaveValue(/vector: \[0N, 0N, -22N\]/);
  await button(page,'Run analysis').click();
  await expect(fea.locator('dl')).toContainText('0, 0, -22 N',{timeout:120_000});
  await button(page,'← Design').click();
  await button(page,'FEA').click();
  await expect(fea.locator('dl')).toContainText('0, 0, -22 N');
  await button(page,'Edit study').click();
  await vector.fill('[0N, 0N, -15N]');
  await expect(fea.locator('.fea-stats')).toHaveCount(0);
  await expect(fea.getByLabel('Study source')).toHaveValue(/-15N/);
});

test('standalone analysis opens directly in FEA and returns to Home',async({page})=>{
  test.setTimeout(90_000);
  await page.goto('/');
  await button(page,'FEA').click();
  await button(page,'Perforated plate').click();
  await expect(page.getByLabel(/Force vector/)).toHaveValue('[0N, 0N, 1.6N]',{timeout:60_000});
  await button(page,'← Home').click();
  await expect(button(page,'Open study or part…')).toBeVisible();
});

test('CAM starts plate milling and carries the imported STEP into contour workholding',async({page})=>{
  test.setTimeout(100_000);
  await page.goto('/');
  await button(page,'CAM').click();
  await openFile(page,'Import STEP…','fixtures/cam/Profile.step');
  const cam=page.getByRole('dialog',{name:'CAM workspace'});
  await expect(cam.locator('header')).toContainText('Profile.step',{timeout:60_000});
  await cam.getByRole('button',{name:'Contour jaws'}).click();
  const jaws=page.getByRole('dialog',{name:'Contour manufacturing review'});
  await expect(jaws.locator('header')).toContainText('Profile.step');
  await expect(jaws.getByRole('button',{name:'Generate & verify'})).toBeEnabled();
  await button(page,'← Plate milling').click();
  await expect(cam).toBeVisible();
});
