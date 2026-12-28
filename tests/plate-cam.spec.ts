import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

test('STEP revision, jaw reuse, collision refusal, nest access and locked package', async ({page},info)=>{
  test.setTimeout(480_000);
  const file=(rev:string)=>'fixtures/cam/Plate-'+rev+'.step';
  await page.goto('/');
  const picker=page.waitForEvent('filechooser');
  await page.getByRole('button',{name:/Import STEP/}).click();
  await (await picker).setFiles(file('A'));
  await expect(page.locator('.workspace-identity small')).toContainText('Plate_A');
  await page.getByRole('button',{name:'CAM',exact:true}).click({timeout:90000});
  const cam=page.getByRole('dialog',{name:'CAM workspace'});
  const download=cam.getByRole('button',{name:/Download review/});
  async function verify(pass=true){
    await expect(download).toBeDisabled();
    await cam.getByRole('button',{name:/generate & verify/i}).click();
    await expect(cam.locator('.cam-state')).toHaveText(/access only|Needs review/,{timeout:120000});
    if(pass)expect(await cam.getByRole('alert').allTextContents()).toEqual([]);
    await expect(download).toBeEnabled({enabled:pass});
  }
  async function replace(rev:string){
    await cam.getByLabel('Replacement STEP').setInputFiles(file(rev));
    await expect(cam.locator('header b')).toHaveText('Plate-'+rev+'.step',{timeout:60000});
    await expect(download).toBeDisabled();
  }
  await verify();
  await cam.getByRole('button',{name:'Inspection',exact:true}).click();
  await expect(cam.frameLocator('iframe').locator('#coverage')).toContainText('reachable');
  await cam.getByRole('button',{name:'Edit nest source'}).click();
  const source=cam.getByLabel('Inspection nest source');
  await source.fill((await source.inputValue()).replace('lift: Length = 18mm','lift: Length = 1mm'));
  await verify(false);
  await expect(cam.getByRole('alert')).toContainText('lift');
  await cam.getByRole('button',{name:'Nest source',exact:true}).click();
  await cam.getByRole('button',{name:'Reset to automatic'}).click();
  await verify();
  await replace('B');
  await verify();
  await expect(cam).toContainText('Same jaw profiles fit');
  await expect(cam.locator('.plate-jaws h3')).toHaveText(['OP10 · Top face','OP20 · Back face']);
  await expect(cam.locator('.plate-jaws').first()).toContainText('Seat the pre-sized stock');
  await expect(cam.locator('.plate-jaws').last()).toContainText('Rotate 180° around X');
  await expect(cam).toContainText('(-19, 5)');
  await page.screenshot({path:info.outputPath('revision.png')});
  const wait=page.waitForEvent('download');
  await download.click();
  const packageFile=await wait;
  await packageFile.saveAs(info.outputPath('Plate-B.zip'));
  const files=unzipSync(await readFile(await packageFile.path()));
  const receipt=JSON.parse(strFromU8(files['revision.json']));
  expect(receipt.previous).not.toEqual(receipt.revision);
  for(const name of ['op10.ngc','op20.ngc','inspection/fixture.step','jaws/op20-FixedJaw.step','inputs/Plate-B.step','inputs/shop.firmament','inputs/firmament.lock.toml','inspection/review.html'])
    expect(createHash('sha256').update(files[name]).digest('hex')).toBe(receipt.sha256[name]);
  expect(strFromU8(files['inputs/Plate-B.step'])).toEqual(await readFile(file('B'),'utf8'));
  expect(files['inputs/Plate-A.step']).toBeUndefined();
  await cam.getByLabel('Machining setups').selectOption('single');
  await verify();
  await expect(cam).toContainText('Setup count changed');
  await cam.getByLabel('Machining setups').selectOption('flip');
  await verify();
  await replace('C');
  await verify();
  await expect(cam).toContainText('Different jaws required');
  await expect(cam.locator('.plate-jaws').last()).toContainText('seat 6.00 →');
  await page.screenshot({path:info.outputPath('relief.png')});
  await replace('D');
  await verify(false);
  await expect(cam.getByRole('alert')).toContainText(/support|clearance|jaw/i);
  await expect(cam.getByRole('alert')).toContainText(/STEP #\d+/);
});

test('STEP with drawing intent checks the named PMI instead of a geometry trial', async ({page})=>{
  await page.goto('/');
  const picker=page.waitForEvent('filechooser');
  await page.getByRole('button',{name:/Open design/}).click();
  await (await picker).setFiles(['fixtures/cam/Plate-B.firmament','fixtures/cam/Plate-B.step']);
  await page.getByRole('button',{name:'CAM',exact:true}).click({timeout:90000});
  const cam=page.getByRole('dialog',{name:'CAM workspace'});
  await cam.getByRole('button',{name:'Generate & verify'}).click();
  await expect(cam.locator('.cam-state')).toHaveText(/passed|Needs review|access only/,{timeout:90000});
  expect(await cam.getByRole('alert').allTextContents()).toEqual([]);
  await expect(cam).toContainText('5/5 reachable');
  await cam.getByRole('button',{name:'Machining',exact:true}).click();
  await expect(cam.frameLocator('iframe').locator('body')).toContainText(/op10/i);
  await cam.getByRole('button',{name:'Inspection',exact:true}).click();
  await expect(cam.frameLocator('iframe').locator('#list')).toContainText('Location');
  await expect(cam).toContainText('Nominal checks passed');
  await expect(cam.getByRole('button',{name:/Download review/})).toBeEnabled();
});

for (const [file,setup] of [['Plate-B','flip'],['Mixed','single'],['Profile','bonded']]) {
  test('Shop planning from '+file+' STEP',async ({page},info)=>{
    test.setTimeout(300_000);
    await page.goto('/');
    const picker=page.waitForEvent('filechooser');
    await page.getByRole('button',{name:/Import STEP/}).click();
    await (await picker).setFiles('fixtures/cam/'+file+'.step');
    await expect(page.locator('.workspace-identity small')).toContainText(file.replace('-','_'));
    await page.getByRole('button',{name:'CAM',exact:true}).click({timeout:90000});
    const cam=page.getByRole('dialog',{name:'CAM workspace'});
    await cam.getByLabel('Machining setups').selectOption(setup);
    const download=cam.getByRole('button',{name:/Download review/});
    const counts:number[]=[];
    for (const shop of setup==='flip'?['Production','Prototype']:['Production']){
      await cam.getByLabel('Shop profile').selectOption(shop);
      await expect(download).toBeDisabled();
      await cam.getByRole('button',{name:/generate & verify/i}).click();
      await expect(cam.locator('.cam-state')).toHaveText(/access only|Needs review/,{timeout:120000});
      expect(await cam.getByRole('alert').allTextContents()).toEqual([]);
      await expect(download).toBeEnabled();
      await expect(cam).toContainText(shop+' · ');
      if(file==='Mixed'){
        for(const kind of ['Slot','Boss','Flat-bottom bore','Pocket']) await expect(cam).toContainText(kind);
        await expect(cam.locator('.plate-jaws svg path')).toHaveCount(4);
      }
      if(file==='Profile'){
        await expect(cam).toContainText('Bonded support checked');
        await expect(cam.getByRole('img',{name:'Profile and bonded pad'})).toBeVisible();
      }
      await page.screenshot({path:info.outputPath(shop+'.png')});
      const wait=page.waitForEvent('download');
      await download.click();
      const entries=unzipSync(await readFile(await (await wait).path()));
      const job=JSON.parse(strFromU8(entries['job.json']));
      expect(job.verification.verified).toBe(true);
      if(file==='Mixed'){
        expect(job.removal.stepVolume).toBeCloseTo(46554.451302,3);
        const bore=job.removal.recoveredPlate.sections.find((s:{kind:string})=>s.kind==='BlindHole');
        expect([bore.from,bore.to,bore.radius]).toEqual([7,12,5]);
        expect(job.removal.recoveredPlate.cuts).toHaveLength(0);
      }
      expect(job.setups[0].machine.name).toBe(shop==='Production'?'ReviewMill':'BenchMill');
      expect(JSON.parse(strFromU8(entries['revision.json'])).options.shopProfile).toBe(shop);
      counts.push(job.controller.events);
    }
    if (setup==='flip') {
      expect(counts[1]).toBeGreaterThan(counts[0]);
      await cam.getByRole('button',{name:'Edit shop source'}).click();
      const source=cam.getByLabel('Firmament shop source');
      const original=await source.inputValue();
      await source.fill(original+'\nConcept Struct LocalMill = Prototype with { clearance: 8mm }\n');
      await cam.getByLabel('Shop instance').fill('LocalMill');
      await expect(download).toBeDisabled();
      await cam.getByRole('button',{name:/generate & verify/i}).click();
      await expect(cam.locator('.cam-state')).toHaveText(/access only|Needs review/,{timeout:120000});
      expect(await cam.getByRole('alert').allTextContents()).toEqual([]);
      await expect(cam).toContainText('LocalMill · BenchMill');
      await expect(download).toBeEnabled();
    }
  });
}
