import { customerPricing, issue, newOffer } from './quotation';
import {expect,it} from 'vitest';
import {strToU8,zipSync} from 'fflate';
import {estimate,reply,sampleRates,type Item} from './estimate';
import {ingest,modes,request,table,type Upload} from './intake';

const batch=request(JSON.stringify({reference:'Demo',rates:{hourly:60,setupMinutes:30,handlingMinutes:2,minimumLot:0},
  lines:[{part:'Pin',quantity:3,material:'Steel',blankUsd:10,cycleMinutes:5,setups:2,extraUsd:5,notes:'private'}]}),'agent');
const manual=batch.items[0];
const calc=(items:Item[])=>estimate({...batch,items});
const file=(name:string,text:string):Upload=>({name,text:async()=>text,size:text.length,arrayBuffer:async()=>new TextEncoder().encode(text).buffer});
const noCam=async()=>{throw Error('unexpected CAM')};

it('costs by lot, uses gross margin, rounds up per unit and keeps internal data private',()=>{
  const report=estimate(batch);
  const amount=report.lines[0].amount!;
  expect(amount.costUsd).toEqual({stock:30,setup:60,run:15,handling:6,extra:5});
  expect(amount.unitCents).toBe(4834);
  expect(report.totalCents).toBe(14502);
  expect(reply(report)).toContain('3 × $48.34 = $145.02');
  expect(reply(report)).not.toMatch(/private|hourly/);
  expect(estimate({...batch,rates:{...batch.rates,minimumLot:'300'}}).totalCents).toBe(30000);
  expect(estimate(request(JSON.stringify(report),'saved'))).toEqual(report);
});

it('blocks incomplete, duplicate, invalid and out of range totals',()=>{
  for(const override of [{quantity:'0'},{quantity:'2.2'},{cycleMinutes:'-7'},{blankUsd:'1e4'},{extraUsd:'NaN'},{quantity:'9007199254740991'}]){
    const report=calc([manual,{...manual,input:{...manual.input,part:'B',...override}}]);
    expect(report.totalCents).toBeNull();
    expect(report.subtotalCents).toBe(14502);
    expect(()=>reply(report)).toThrow();
  }
  expect(calc([manual,manual]).totalCents).toBeNull();
  expect(estimate({...batch,rates:{...sampleRates,marginPercent:'100'}}).totalCents).toBeNull();
  expect(()=>request('{"lines":[{"part":"P","price":100}]}','x')).toThrow(/price/);
});

it('uses CAM evidence for aluminum only, distrusts archived plans and preserves the original STEP identity',()=>{
  const item=table('Part,Qty\nPin,10')[0];
  item.evidence={file:'Pin.step',sha256:'abc',plan:{stockMm:[100,100,10],feedMinutes:10,tools:[],revision:'r',setups:1,holding:'vise'}};
  const report=calc([item]);
  expect(report.lines[0].amount!.costUsd.stock).toBeCloseTo(32.4);
  const restored=request(JSON.stringify(report),'saved');
  expect(restored.items[0].evidence?.sha256).toBe('abc');
  expect(estimate(restored).totalCents).toBeNull();
  item.input.material='Titanium';
  expect(calc([item]).totalCents).toBeNull();
});

it('keeps supplier notes, supports preambles and maps multilingual headers without using target prices',()=>{
  expect(table('RFQ 215\n\n图号\t数量\t材料\tTarget price\nB\t4\tSteel\t0.3')[0].input)
    .toMatchObject({part:'B',quantity:'4',material:'Steel',notes:'Target price = 0.3',blankUsd:''});
  expect(table('P/N;Qty;Notes\n"Plate,A";2;"A; B"')[0].input.notes).toBe('A; B');
  expect(()=>table('File,Part,Qty\nA,B,3')).toThrow(/Multiple/);
});

it('retains malformed input as an unresolved line beside a valid request',async()=>{
  const {items}=await ingest([file('ok.csv','Part,Qty,BlankUsd,RunMin\nA,2,5,8'),file('bad.csv','Price,Qty\n1,2')],noCam,modes[0],()=>{});
  expect(items[1].issue).toMatch(/header/);
  expect(calc(items)).toMatchObject({priced:1,totalCents:null});
});

it('reads wide values-only Excel with title and missing row addresses',async()=>{
  const bytes=zipSync({
    'xl/workbook.xml':strToU8('<workbook xmlns:r="urn:rel"><sheets><sheet r:id="a"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':strToU8('<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml':strToU8('<worksheet><sheetData>'+[['RFQ'],[],['File','Qty','Material','BlankUsd','CycleMinutes'],['P','3','Steel','4','12']]
      .map((cells,i)=>cells.length?'<row r="'+(i+1)+'">'+cells.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row>':'').join('')+'</sheetData></worksheet>'),
  });
  const {items}=await ingest([{...file('test.xlsx',''),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],noCam,modes[0],()=>{});
  expect(items[0].input).toMatchObject({part:'P',quantity:'3',cycleMinutes:'12'});
  expect(calc(items).priced).toBe(1);
});

it('projects only customer prices and refuses incomplete or expired quotations',()=>{
  const report=estimate(batch);
  const offer=newOffer(report);
  expect(offer.prices).toEqual({lines:[{description:'Pin',qty:3,material:'Steel',unit:'$48.34',amount:'$145.02'}],
    range:false,total:'$145.02'});
  expect(offer.firm).toBe(false);
  expect(JSON.stringify(offer)).not.toMatch(/private|hourly|margin|costUsd|supplierRef/);
  expect(()=>customerPricing(estimate({...batch,items:[]}))).toThrow(/every line/);
  offer.number='Q1';offer.customer='Customer';offer.shop.shop='Shop';offer.shop.contact='Shop contact';
  offer.expires='2000-01-01';
  expect(issue(offer)).toMatch(/Validity/);
  offer.expires=offer.issued;
  expect(issue(offer)).toMatch(/scope/);
  Object.assign(offer.shop,{lead:'2 weeks',payment:'Net 30',delivery:'Pickup'});
  offer.scope='Per supplied drawing';
  expect(issue(offer)).toBe('');
  offer.prices.range=true;
  offer.firm=true;
  expect(issue(offer)).toMatch(/budgetary/);
});
