import {it,expect} from 'vitest';
import {emptyBreak,emptyLine,estimate,reply,sampleRates,type Item} from './estimate';
import {request} from './intake';
import {customerPricing,newOffer} from './quotation';
import {editInput,repeat,replacePart,resume,type Revision} from './revisions';

const input={...emptyLine,part:'Clip',quantity:'10',drawingRev:'B',material:'Steel',blankUsd:'3',cycleMinutes:'2',
  supplierName:'Internal shop',supplierPart:'PRIVATE-A12',supplierContact:'PRIVATE',supplierRef:'QA',packSize:'8',packUsd:'11'};
const lot={...emptyBreak,quantity:'25',packUsd:'10',supplierRef:'QB'};
const make:Item={input,source:'manual',breaks:[lot]};
const batch=(item:Item)=>({reference:'R1',rates:sampleRates,items:[item]});
const calc=(item:Item)=>estimate(batch(item));

it('recomputes independent lots without summing alternatives or exposing supplier inputs',()=>{
  const report=calc(make);
  const option=report.lines[0].options[0];
  expect(report.totalCents).toEqual(calc({...make,breaks:[]}).totalCents);
  expect(option.amount?.lotCents).toEqual(calc({...make,input:{...input,quantity:'25'},breaks:[]}).totalCents);
  expect(option.amount!.unitCents).toBeLessThan(report.lines[0].amount!.unitCents);
  expect(customerPricing(report).total).toContain('one quantity');
  expect(JSON.stringify(customerPricing(report))+reply(report)).not.toMatch(/PRIVATE|Internal shop|Estimated total/);
  expect(estimate(request(JSON.stringify(report),'restore'))).toEqual(report);
  for(const quantity of ['','10','010','0','2.5','-5','1e6','9007199254740992']) {
    const invalid=calc({...make,breaks:[{...lot,quantity}]});
    expect(invalid.totalCents).toBeNull();
    expect(()=>customerPricing(invalid)).toThrow();
  }
});
it('orders whole packs per quantity, rejects unconfirmed lot offers and invalidates changed vendor quotes',()=>{
  const buy={...make,input:{...input,route:'buy'}};
  const [line]=calc(buy).lines;
  expect(line.amount?.packs).toBe(2);
  expect(line.options[0].amount?.costUsd.purchase).toBe(40);
  expect(calc({...buy,breaks:[{...lot,supplierRef:''}]}).totalCents).toBeNull();
  expect(calc(editInput(buy,'supplierContact','New contact')).totalCents).toBeTruthy();
  const changed=editInput(buy,'supplierPart','P2');
  expect(changed.input.packUsd).toBe('');
  expect(changed.breaks![0].supplierRef).toBe('');
  const outside={...make,input:{...input,route:'subcontract',subcontractUsd:'50',subcontractRef:'Q'}};
  expect(calc(outside).totalCents).toBeNull();
  const approved={...outside,breaks:[{...lot,subcontractRef:'Q2',subcontractUsd:'97'}]};
  expect(calc(approved).lines[0].options[0].amount?.costUsd.subcontract).toBe(97);
});
it('branches without carrying approval, avoids occupied revision numbers and forgets stale scope',()=>{
  const report=calc(make);
  const offer={...newOffer(report),number:'Q5',revision:'09',firm:true,scope:'Old hole',customer:'Customer'};
  const entry:Revision={report,offer,pdf:new Blob(),savedAt:'now'};
  const copy=repeat(entry,[entry,{...entry,offer:{...offer,revision:'10'}}]);
  expect(copy.draft.offer).toMatchObject({revision:'11',firm:false,customer:'Customer'});
  expect(copy.batch.items[0].input.supplierRef).toBe('');
  const alternate=editInput(make,'quantity','15');
  expect(resume(calc(alternate),copy.draft).scope).toBe('Old hole');
  const changed=editInput(make,'drawingRev','C');
  expect(calc(changed).totalCents).toBeNull();
  const revised={...changed,input:{...changed.input,cycleMinutes:'6',blankUsd:'5'}};
  expect(resume(calc(revised),copy.draft).scope).toBe('');
  expect(entry.offer).toMatchObject({revision:'09',firm:true,scope:'Old hole'});
});
it('rejects failed replacement and drops previous costs and fixture evidence on changed CAD with the same filename',()=>{
  const file='Clip.step';
  const original={...make,evidence:{file,sha256:'a'},needsFixture:true};
  expect(()=>replacePart(original,{file,sha256:'b',error:'bad trim'})).toThrow(/bad trim/);
  const replacement=replacePart(original,{file,sha256:'b',plan:{revision:'b',stockMm:[8,8,8],holding:'vise',feedMinutes:2,tools:[],setups:1}});
  expect(replacement.input).toMatchObject({supplierName:input.supplierName,supplierPart:'',blankUsd:'',cycleMinutes:'',drawingRev:''});
  expect(replacement.breaks).toEqual([{...emptyBreak,quantity:'25'}]);
  expect(replacement.needsFixture).toBe(true);
});
