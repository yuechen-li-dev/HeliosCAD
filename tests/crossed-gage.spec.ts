import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';

async function openStudy(page: Page) {
  await page.goto('/');
  await page.getByRole('button',{ name:'Open Bearing mount',exact:true }).click();
  await page.getByRole('button',{ name:'Quality',exact:true }).click({timeout:60_000});
  const q=page.getByRole('dialog',{name:'Quality'});
  await q.getByText('Gage R&R',{exact:true}).click();
  return q;
}

test('crossed study uses the bore tolerance, resumes blinded trials and recomputes after a correction', async ({page})=>{
  const q=await openStudy(page);
  await expect(q).toContainText('0.021 mm tolerance width');
  await q.getByLabel('Study name').fill('Bore repeatability');
  await q.getByLabel('Method',{exact:true}).selectOption('Bore gauge');
  await q.getByLabel('Gage ID').fill('B-14');
  await q.getByLabel('Part IDs').fill('L, H');
  await q.getByLabel('Operator IDs').fill('Lin, Lee');
  await q.getByText('Start study').click();
  const input=q.getByLabel('Measurement (mm)');
  const record=q.getByText('Record and advance');
  const coverage=(n:number)=>expect(q).toContainText(n+' / 8 readings');
  await input.fill('22.007');
  await record.click();
  await coverage(1);
  await expect(q).not.toContainText('22.007');
  await q.getByText('← First article').click();
  await q.getByText('← Design').click();
  await page.getByRole('button',{ name:'Quality',exact:true }).click();
  await q.getByText('Gage R&R',{exact:true}).click();
  await coverage(1);
  for(let i=1;i<8;i++){
    if (i===4) await q.getByLabel('Current operator').selectOption('Lee');
    const isHigh=(await q.locator('.gr-spec h2').innerText()).endsWith('H');
    await input.fill((22.003+(isHigh ? .01 : 0)+i*.0004).toFixed(4));
    await record.click();
    await coverage(i+1);
    if(i===6) await expect(q.getByText('Results',{exact:true})).toBeDisabled();
  }
  await q.getByText('Calculate ANOVA').click();
  const first=await q.locator('.gr-stats').innerText();
  await q.getByText('Readings',{exact:true}).click();
  await q.getByText('Correct',{exact:true}).first().click();
  await input.fill('22.011');
  await q.getByLabel('Correction reason').fill('Transcription error');
  await q.getByText('Save correction').click();
  await expect(q.getByText('Calculate ANOVA')).toBeVisible();
  await q.getByText('Readings',{exact:true}).click();
  await expect(q).toContainText('Superseded');
  await q.getByText('Results',{exact:true}).click();
  await expect(q.locator('.gr-stats')).toBeVisible();
  const corrected=await q.locator('.gr-stats').innerText();
  expect(corrected).not.toBe(first);
  const download=page.waitForEvent('download');
  await q.getByText('Download study ZIP').click();
  const zip=unzipSync(await readFile(await (await download).path()));
  const restoredPage=await page.context().browser()!.newPage({baseURL:page.url()});
  try {
    const fresh=await openStudy(restoredPage);
    await fresh.getByLabel('Restore study').setInputFiles({
      name:'study.json',mimeType:'application/json',buffer:Buffer.from(zip['study.json'])
    });
    await fresh.getByText('Calculate ANOVA').click();
    expect(await fresh.locator('.gr-stats').innerText()).toBe(corrected);
  } finally { await restoredPage.close(); }
});

test('published Minitab worksheet through the UI and exported report', async ({ page })=>{
  test.skip(!process.env.HELIOS_GAGE_REFERENCE,'Run scripts/verify-crossed-gage.mjs first and set HELIOS_GAGE_REFERENCE=1.');
  const q=await openStudy(page);
  await q.getByLabel('Study name').fill('Minitab · GageData');
  await q.getByLabel('Characteristic',{exact:true}).selectOption('');
  await q.getByLabel('Measurement name').fill('Reference measurement');
  await q.getByLabel('Specification width (mm)').fill('8');
  await q.getByLabel('Method',{exact:true}).selectOption('Other');
  await q.getByLabel('Gage ID').fill('GageData.MWX');
  await q.getByLabel('Trials per part').fill('3');
  await q.getByText('Start study').click();
  await q.getByText('Paste',{exact:true}).click();
  const text=await readFile('artifacts/local/quality/minitab.tsv','utf8');
  const box=q.getByLabel('Study readings');
  await box.fill(text.split('\n').slice(0,3).join('\n')+'\n'+text.split('\n')[1]);
  await expect(q.getByRole('alert')).toContainText('already measured');
  await box.fill(text);
  await q.getByText('Import 90 readings').click();
  await q.getByText('Calculate ANOVA').click();
  await expect(q.locator('.gr-stats')).toContainText('27.86%');
  await expect(q.locator('.gr-stats')).toContainText('22.68%');
  await expect(q).toContainText('0.974106');
  await expect(q).toContainText('Range outside control limits for B on part 4.');
  await page.screenshot({path:'artifacts/local/quality/gage-results.png'});
  const download=page.waitForEvent('download');
  await q.getByText('Download study ZIP').click();
  const file=await download;
  await file.saveAs('artifacts/local/quality/gage-results.zip');
  const zip=unzipSync(await readFile(await file.path()));
  const json=JSON.parse(strFromU8(zip['anova.json']));
  const ref=JSON.parse(await readFile('artifacts/local/quality/minitab-comparison.json','utf8'));
  expect(json).toEqual(ref.result);
  const html=strFromU8(zip['report.html']);
  expect(html).toContain('27.86%');
  await writeFile('artifacts/local/quality/gage-report.html',html);
  await page.setContent(html);
  await page.getByText('Readings, means and ranges by cell (mm)').click();
  await expect(page.locator('details tbody tr')).toHaveCount(30);
  await expect(page.locator('details tbody tr').first()).toContainText(text.split('\n')[1].split('\t')[3]);
  expect(JSON.parse(strFromU8(zip['study.json'])).events).toHaveLength(90);
  expect(strFromU8(zip['readings.tsv']).replaceAll('\r','')).toBe(text);
});

test('an unlabelled part can run an independent study with a retained interaction',async ({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Open Mounting plate',exact:true}).click();
  await page.getByRole('button',{name:'Quality',exact:true}).click({timeout:60000});
  const q=page.getByRole('dialog',{name:'Quality'});
  await expect(q).toContainText('No inspection requirements');
  await q.getByText('Gage R&R',{exact:true}).click();
  await q.getByLabel('Study name').fill('Interaction check');
  await q.getByLabel('Measurement name').fill('Reference measurement');
  await q.getByLabel('Specification width (mm)').fill('8');
  await q.getByLabel('Method',{exact:true}).selectOption('Caliper');
  await q.getByLabel('Gage ID').fill('C-1');
  await q.getByLabel('Part IDs').fill('1, 2');
  await q.getByLabel('Operator IDs').fill('A, B');
  await q.getByText('Start study').click();
  await q.getByText('Paste',{exact:true}).click();
  await q.getByLabel('Study readings').fill([
    'Part,Operator,Trial,Measurement',
    '1,A,1,12.5','1,A,2,13.5','1,B,1,8.5','1,B,2,9.5',
    '2,A,1,10.5','2,A,2,11.5','2,B,1,18.5','2,B,2,19.5'
  ].join('\n'));
  await q.getByText('Import 8 readings').click();
  await q.getByText('Calculate ANOVA').click();
  await expect(q).toContainText('Interaction retained');
  await expect(q).toContainText('Negative component estimates');
  await expect(q).toContainText('36.25000');
  await expect(q).toContainText('144.000');
});
