import {expect,test} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {getDocumentProxy,extractText} from 'unpdf';

test('repeat RFQ keeps the original and recalculates revised STEP breaks',async({page},info)=>{
  test.setTimeout(180000);
  page.on('dialog',async d=>{await d.accept();});
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  const fill=async (values:Record<string,string>)=>{
    for(const [k,v] of Object.entries(values)) await field(k).fill(v);
  };
  async function download(name:string,file:string) {
    const dl=page.waitForEvent('download');
    await button(name).click();
    await (await dl).saveAs(info.outputPath(file));
    return readFile(info.outputPath(file));
  }
  async function archive(rev:string) {
    await page.getByRole('checkbox',{name:/Issue a firm/}).check();
    await button('Save revision').click();
    await expect(button('Revision saved')).toBeVisible();
    const bytes=await download('Download PDF','plate-'+rev+'.pdf');
    const doc=await getDocumentProxy(new Uint8Array(bytes));
    try {
      const {text}=await extractText(doc,{mergePages:true});
      expect(text).toContain('Choose one quantity per part');
      expect(text).toContain('Plate-'+rev);
      expect(text).not.toMatch(/PRIVATE|hourly|margin|INTERNAL|Northline|TOTAL  ?\/  ?USD/);
    }finally{await doc.loadingTask.destroy();}
    return bytes;
  }
  await page.goto('/');
  await button('Quote parts').click();
  await page.locator('.rfq-tools input[type=file]').setInputFiles('fixtures/cam/Plate-A.step');
  await expect(button('Quotation PDF')).toBeEnabled({timeout:60000});
  await fill({'Customer and RFQ reference':'RFQ-701','Drawing revision':'A','Quantity':'10','Material':'6061-T6','Internal notes':'INTERNAL'});
  await button('+ Quantity').click();
  await fill({'Break quantity 1':'50'});
  await page.getByText('Supplier · internal only').click();
  await fill({'Supplier name':'Northline','Supplier contact':'PRIVATE','Supplier part number':'STOCK-A'});
  const first=JSON.parse((await download('Save JSON','A.json')).toString());
  expect(first.lines[0].evidence.plan.feedMinutes).toBeGreaterThan(0);
  await button('Quotation PDF').click();
  await fill({'Quote number':'Q-1176','Revision':'01','Customer':'Cedarline Robotics','Shop name':'Alder Ridge Machining',
    'Email / phone':'quotes@alderridge.example   /   (206) 555-0146','Shop address (optional)':'480 Mill Way, Everett, WA 98201',
    'Scope and exclusions':'Machine the mounting plate to Plate-A, revision A. Includes drilling, counterboring, countersinking and deburring. Supplied as machined, without coating. Select one lot size.',
    'Lead time':'10 business days from drawing approval and order.','Payment':'Net 30 days from invoice date.','Delivery':'Pickup in Everett, WA.'});
  const original=await archive('A');
  await fill({'Payment':'Net 60'});
  await button('Save revision').click();
  await expect(page.getByText(/number and revision already exist/)).toBeVisible();

  await page.reload();
  await button('Quote parts').click();
  await button('Saved quotes').click();
  expect((await download('Original PDF','original.pdf')).equals(original)).toBe(true);
  await button('New revision').click();
  await expect(field('Supplier name')).toHaveValue('Northline');
  await expect(button('Quotation PDF')).toBeDisabled();
  const pick=page.waitForEvent('filechooser');
  await button('Replace STEP').click();
  await (await pick).setFiles('fixtures/cam/Plate-B.step');
  await expect(page.locator('.rfq-previous')).toContainText('CAD changed',{timeout:60000});
  await expect(field('Supplier part number')).toHaveValue('');
  await fill({'Drawing revision':'B','Quantity':'25','Supplier part number':'STOCK-B'});
  await button('+ Quantity').click();
  await fill({'Break quantity 2':'50'});
  await expect(button('Quotation PDF')).toBeDisabled();
  await fill({'Break quantity 2':'100'});
  const second=JSON.parse((await download('Save JSON','B.json')).toString());
  const line=second.lines[0];
  expect(line.evidence.sha256).not.toEqual(first.lines[0].evidence.sha256);
  expect(line.evidence.plan.feedMinutes).toBeGreaterThan(0);
  expect([line,...line.options].map(l=>l.amount.quantity)).toEqual([25,50,100]);
  await page.screenshot({path:info.outputPath('estimate.png'),fullPage:true});
  await button('Quotation PDF').click();
  await expect(field('Revision')).toHaveValue('02');
  await expect(field('Payment')).toHaveValue('Net 30 days from invoice date.');
  await expect(field('Customer')).toHaveValue('Cedarline Robotics');
  await expect(field('Scope and exclusions')).toHaveValue('');
  await expect(page.getByRole('checkbox',{name:/Issue a firm/})).not.toBeChecked();
  await fill({'RFQ reference (optional)':'RFQ-701-B',
    'Scope and exclusions':'Machine to Plate-B, revision B, with the revised through-hole location. Includes the counterbore, countersink and deburring. Supplied as machined, without coating. Select one lot size.'});
  await archive('B');
  await button('← Estimate').click();
  await button('Saved quotes').click();
  await expect(page.locator('.rfq-history section')).toHaveCount(2);
  await page.screenshot({path:info.outputPath('history.png')});
});
