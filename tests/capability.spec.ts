import {test,expect,type Page,type Locator} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {strFromU8,unzipSync} from 'fflate';

async function setup(page:Page) {
  await page.goto('/');
  await page.getByRole('button',{name:'Open Bearing mount',exact:true}).click();
  await page.getByRole('button',{name:'Quality',exact:true}).click({timeout:60000});
  const q=page.getByRole('dialog',{name:'Quality'});
  await q.getByText('Capability',{exact:true}).click();
  await q.getByLabel('Machine, fixture').fill('Reference');
  await q.getByLabel('Lot / run').fill('Verification only');
  return q;
}

async function download(page:Page,q:Locator,name:string) {
  const pending=page.waitForEvent('download');
  await q.getByText('Download analysis ZIP').click();
  const file=await pending;
  await file.saveAs('artifacts/local/quality/'+name+'.zip');
  const zip=unzipSync(await readFile(await file.path()));
  const html=strFromU8(zip['report.html']);
  await writeFile('artifacts/local/quality/'+name+'.html',html);
  await page.screenshot({path:'artifacts/local/quality/'+name+'.png'});
  return {html,run:JSON.parse(strFromU8(zip['study.json']))};
}

test('drift in the bearing bore stays on hold despite 100 in-spec readings and high Cpk',async({page})=>{
  const q=await setup(page);
  await expect(q.getByLabel('LSL (mm)')).toHaveValue('22');
  await expect(q.getByLabel('USL (mm)')).toHaveValue('22.021');
  await q.getByLabel('Study name').fill('Bore drift');
  await q.getByLabel('Subgroup size').fill('4');
  await q.getByLabel('Correct pooled').uncheck();
  const readings=q.getByRole('textbox',{name:'Readings (mm)',exact:true});
  await readings.fill('22.001\n22.002');
  await q.getByText('Analyze process').click();
  await expect(q.getByRole('alert')).toContainText('Incomplete final subgroup');
  const matrix=Array.from({length:25},(_,i)=>[-1.5,-.5,.5,1.5].map(o=>(22+(10.5+(i-12)*2/3+o)/1000).toFixed(9)).join('\t'));
  await readings.fill(matrix.join('\n'));
  await q.getByText('Analyze process').click();
  await expect(q.locator('.cap-heading')).toContainText('Hold');
  await expect(q).toContainText('Control chart signal');
  await expect(q.locator('.cap-scores')).toContainText('0 / 100');
  await q.getByText('Save snapshot').click();
  await expect(q.getByText('Saved locally')).toBeVisible();
  const {run}=await download(page,q,'bore-drift');
  expect(run.result.within.critical).toBeCloseTo(2.711088,5);
  expect(run.result.overall.critical).toBeCloseTo(.705565,5);
  await q.getByText('← Study setup').click();
  await q.getByText('← Quality').click();
  await q.getByText('← Design').click();
  await page.getByRole('button',{name:'Quality',exact:true}).click();
  await q.getByText('Capability',{exact:true}).click();
  await q.getByLabel('Archived studies').selectOption('Bore drift');
  await expect(q.locator('.cap-heading')).toContainText('Hold');
  await expect(q.locator('.cap-scores')).toContainText('2.71');
});

test('Minitab piston ring worksheet, statistical review and standalone report',async({page})=>{
  test.skip(!process.env.HELIOS_CAPABILITY_REFERENCE,'Run verify-capability.mjs and set HELIOS_CAPABILITY_REFERENCE=1');
  const q=await setup(page);
  await q.getByLabel('Characteristic',{exact:true}).selectOption('');
  await q.getByLabel('Measurement name').fill('Diameter');
  await q.getByLabel('Study name').fill('Piston rings · Minitab');
  await q.getByLabel('LSL (mm)').fill('73.95');
  await q.getByLabel('USL (mm)').fill('74.05');
  await q.getByLabel('Target (mm)').fill('74');
  await q.getByRole('textbox',{name:'Readings (mm)',exact:true}).fill(await readFile('artifacts/local/quality/piston.tsv','utf8'));
  await q.getByText('Analyze process').click();
  await expect(q.locator('.cap-scores strong')).toHaveText(['1.66','1.62','1.63','1.60','0 / 125']);
  const {html,run}=await download(page,q,'piston-report');
  const ref=JSON.parse(await readFile('artifacts/local/quality/piston-comparison.json','utf8'));
  expect(run.result).toEqual(ref.result);
  await q.getByText('← Study setup').click();
  await q.getByLabel('Gage resolution').fill('0.001');
  await q.getByLabel('Sampling and subgroup').fill('Synthetic sign-off test · 25 consecutive groups of five');
  await q.getByLabel('Reviewed by').fill('QA simulation');
  await q.getByLabel('Method and gage').fill('Simulation of reviewed instrument only');
  for(const label of ['Time order','Independent observations','Distribution reviewed','Use approximate']) await q.getByLabel(label).check();
  await q.getByText('Analyze process').click();
  await expect(q.locator('.cap-heading')).toContainText('Meets policy');
  await q.getByText('← Study setup').click();
  await q.getByLabel('Subgroup size').fill('1');
  await expect(q.getByLabel('Distribution reviewed')).not.toBeChecked();
  await q.getByText('Analyze process').click();
  await expect(q.locator('.cap-heading')).toContainText('Hold');
  await expect(q.locator('svg[aria-label="Individuals chart"] circle')).toHaveCount(125);
  const single=await download(page,q,'piston-singles');
  expect(single.run.result.location.points).toHaveLength(125);
  expect(single.run.result.spread.points).toHaveLength(124);
  expect(single.run.result.location.outside).toEqual([67]);
  await page.setContent(html);
  await expect(page.locator('svg')).toHaveCount(3);
  await expect(page.locator('.cap-heading')).toContainText('Hold');
  await page.locator('summary').click();
  await expect(page.locator('details tbody tr')).toHaveCount(125);
});
