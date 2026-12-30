import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { extractText, getDocumentProxy } from 'unpdf';

test('customer PDF paginates a batch and keeps the shop calculation private', async ({page})=>{
  await page.goto('/');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Quote parts').click();
  await button('Paste rows').click();
  const rows=Array.from({length:30},(_,i)=>'Bracket-'+(i+1)+',2,Steel,18,4,private-review');
  await page.getByLabel('RFQ rows').fill(['Part,Qty,Material,BlankUsd,CycleMinutes,Notes',...rows].join('\n'));
  await button('Import rows').click();
  await button('Quotation PDF').click();
  await expect(button('Download PDF')).toBeDisabled();
  for(const [name,value] of Object.entries({
    'Quote number':'Q-432','Customer':'Example customer','Shop name':'Example shop','Email / phone':'shop@example.com',
    'Scope and exclusions':'Machine and deburr. Ø22 mm bore.','Lead time':'3 weeks','Payment':'Net 30','Delivery':'Shop pickup'
  })) await page.getByLabel(name,{exact:true}).fill(value);
  await button('Save shop defaults').click();
  await page.getByRole('checkbox',{name:/Issue a firm/}).check();
  const next=page.waitForEvent('download');
  await button('Download PDF').click();
  const doc=await getDocumentProxy(new Uint8Array(await readFile(await (await next).path())));
  try {
    expect(doc.numPages).toBeGreaterThan(1);
    const {text}=await extractText(doc,{mergePages:true});
    for(const expected of ['Bracket-1','Bracket-30','Q-432','Net 30','Ø22']) expect(text).toContain(expected);
    expect(text).not.toMatch(/private-review|costUsd|hourly|margin|DRAFT/);
  } finally {await doc.loadingTask.destroy();}
  await page.getByLabel('Valid through',{exact:true}).fill('2000-01-01');
  await expect(button('Download PDF')).toBeDisabled();
});

test('gearset BOM counts repeated placements and hands order quantities to Quotes', async ({page})=>{
  test.setTimeout(200_000);
  await page.goto('/');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Open Planetary gearset').click();
  await button('BOM').click({timeout:150_000});
  const bom=page.getByRole('dialog',{name:'Bill of materials'});
  await expect(bom).toContainText('5 items · 9 parts per assembly');
  await bom.getByLabel('Assemblies',{exact:true}).fill('2');
  await expect(bom).toContainText('18 parts');
  await bom.getByRole('button',{name:/Satellite/}).click();
  await expect(bom).toContainText('Planetary.East.Wheel');
  await bom.getByLabel('Supplier',{exact:true}).fill('Precision Gears');
  await bom.getByLabel('Supplier part',{exact:true}).fill('S-14');
  await bom.getByLabel('Supplier contact',{exact:true}).fill('sales@example.com');
  const next=page.waitForEvent('download');
  await button('Parts CSV').click();
  const csv=await readFile(await (await next).path());
  await page.goto('/');
  await button('Quote parts').click();
  await page.locator('.rfq input[type=file]').setInputFiles({name:'order.csv',mimeType:'text/csv',buffer:csv});
  await expect(page.locator('button.rfq-row')).toHaveCount(5);
  await page.locator('button.rfq-row').filter({hasText:'Satellite'}).click();
  await expect(page.getByLabel('Quantity',{exact:true})).toHaveValue('6');
  await expect(page.getByLabel('Supplier name',{exact:true})).toHaveValue('Precision Gears');
  await expect(page.getByLabel('Supplier part number',{exact:true})).toHaveValue('S-14');
  await expect(page.getByLabel('Supplier contact',{exact:true})).toHaveValue('sales@example.com');
  await expect(button('Quotation PDF')).toBeDisabled();
});
