import {test,expect,type Locator} from '@playwright/test';
import {readFile} from 'node:fs/promises';

function readings(seed=1) {
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return (seed+.5)/4294967296;
  }
  return Array.from({length:125},()=> (22.0105+.0015*Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random())).toFixed(5));
}

async function review(panel:Locator,kind:string) {
  await panel.getByLabel('Applicability').fill('Synthetic · 6061 · OP10 precision bore only');
  await panel.getByLabel('DFM reviewer').fill('QA simulation');
  await panel.getByLabel('Expires at').fill(new Date(Date.now()+86400000*3).toISOString().slice(0,10));
  await panel.getByRole('button',{name:'Cite for '+kind}).click({timeout:10000});
  await expect(panel.getByText('Download citation')).toBeVisible();
}

test('a qualified PMI study supports separate design and CAM citations',async({page})=>{
  test.setTimeout(360000);
  await page.goto('/');
  await page.getByRole('button',{name:'Open Bearing mount',exact:true}).click();
  await page.getByRole('button',{name:'Quality',exact:true}).click({timeout:90000});
  const q=page.getByRole('dialog',{name:'Quality'});
  await q.getByText('Capability',{exact:true}).click();
  await q.getByLabel('Study name').fill('Bore review');
  await q.getByLabel('Machine, fixture').fill('ReviewMill · Op10 · BoreTool');
  await q.getByLabel('Lot / run').fill('Simulated');
  await q.getByRole('textbox',{name:'Readings (mm)',exact:true}).fill(readings().join('\n'));
  await q.getByLabel('Gage resolution').fill('0.00001');
  await q.getByLabel('Sampling and subgroup').fill('25 groups of five · simulation');
  await q.getByLabel('Reviewed by').fill('Simulated QA');
  await q.getByLabel('Method and gage').fill('Simulated MSA');
  for(const label of ['Time order','Independent observations','Distribution reviewed']) await q.getByLabel(label).check();
  await q.getByText('Analyze process').click();
  await expect(q.locator('.cap-heading')).toContainText('Meets policy');
  await q.getByText('Save snapshot').click();
  await review(q,'design review');
  await q.getByLabel('Withdrawal reason').fill('Test of withdrawal');
  await q.getByText('Withdraw citation').click();
  await expect(q.getByText('Withdrawn',{exact:true})).toBeVisible();
  await q.getByText('← Study setup').click();
  await q.getByText('← Quality').click();
  await q.getByText('← Design').click();
  await page.getByRole('button',{name:'CAM',exact:true}).click();
  const cam=page.getByRole('dialog',{name:'CAM workspace'});
  const verify=cam.getByRole('button',{name:'Verify & prepare LinuxCNC'});
  await verify.click();
  const studies=cam.getByLabel('Qualified study');
  await studies.selectOption('Bore review',{timeout:120000});
  await review(cam,'this job');
  await cam.getByText('Download citation').scrollIntoViewIfNeeded();
  await page.screenshot({path:'artifacts/local/quality/dfm.png'});
  const download=page.waitForEvent('download');
  await cam.getByText('Download citation').click();
  const file=await download;
  await file.saveAs('artifacts/local/quality/dfm-citation.json');
  const {citation,run}=JSON.parse(await readFile(await file.path(),'utf8'));
  expect(citation.jobHash).toHaveLength(64);
  expect(citation.baseline).toBe(run.baseline);
  expect(run.result.decision).toBe('Meets policy');
  await cam.getByLabel(/Clearance/).fill('6');
  await verify.click();
  await studies.selectOption('Bore review',{timeout:120000});
  await expect(cam.getByText('Cite for this job')).toBeVisible();
  await expect(cam.getByText('Download citation')).toHaveCount(0);
});
