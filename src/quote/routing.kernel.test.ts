import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {kernel} from '../test/kernel';
import {defaultPolicy,estimate,judge,reply,sampleRates,type Batch} from './estimate';
import {ingest,modes,request,table} from './intake';

const read=(name:string)=>readFileSync('fixtures/cam/'+name,'utf8');
const routing=async(batch:Batch)=>estimate(batch,await judge(batch,await kernel()));

it('judges the same CAM lot three ways and sells only the selected route',async()=>{
  const {items}=await ingest(['Plate-A.step','sourcing.csv'].map(name=>new File([read(name)],name)),kernel,modes[0],()=>{});
  const batch={items,reference:'Example',rates:sampleRates};
  expect(estimate(batch).totalCents).toBeNull();
  const review=await judge(batch,await kernel());
  const made=estimate(batch,review);
  expect(made.lines[0].basis).toBe('CAM feed');
  expect(made.lines[0].decision?.winner?.id).toBe('Make');
  const item=items[0];
  const multi=await routing({...batch,items:[{...item,breaks:[
    {quantity:'50',supplierRef:'Sample-B',packUsd:'1',subcontractRef:'',subcontractUsd:''}
  ]}]});
  expect(multi.lines[0].decision?.winner?.id).toBe('Make');
  expect(multi.lines[0].options[0].decision?.winner?.id).toBe('Buy');
  expect(multi.lines[0].options[0].amount?.quantity).toEqual(50);
  const fixture={originalStepSha256:'previous',stepSha256:item.evidence!.sha256,shopSha256:'example',
    profile:'test',mount:'test',reason:'test',newFeedMinutes:20,outstanding:[]};
  const withJaws=async(decision:'Keep'|'Recut'|'Replace')=>
    routing({...batch,items:[{...item,fixture:{...fixture,decision},input:{...item.input,jawBlanksUsd:'100'}}]});
  expect((await withJaws('Keep')).lines[0].amount?.costUsd.jaws).toBe(0);
  expect((await withJaws('Recut')).lines[0].amount?.costUsd.jaws).toBe(35);
  expect((await withJaws('Replace')).lines[0].basis).toBe('Buy');
  expect(estimate({...batch,rates:{...sampleRates,hourly:'200'}},review).totalCents).toBeNull();
  const busy=await routing({...batch,policy:{...defaultPolicy,profile:'Busy'}});
  expect(busy.lines[0].amount?.costUsd).toEqual({purchase:220,procurement:17.5,extra:0});
  expect(busy.lines[0].decision?.candidates.find(c=>c.id==='Make')?.rules.some(r=>r.result.code==='capacity'&&!r.result.passed)).toBe(true);
  const rush=await routing({...batch,policy:{...defaultPolicy,profile:'Rush'}});
  expect(rush.lines[0].amount?.costUsd).toEqual({subcontract:280,procurement:17.5,extra:0});
  expect(rush.totalCents).toBe(37190);
  expect(reply(rush)).toContain('Subcontracted');
  expect(reply(rush)).not.toMatch(/Sample-|policy|dayValueUsd|Rush|procurement/);
  const restored=request(JSON.stringify(rush),'saved');
  expect(restored.policy?.profile).toBe('Rush');
  expect(estimate(restored).totalCents).toBeNull();
});

it('requires complete comparable evidence, rejects late offers, and honors custom policies',async()=>{
  const item=table(read('sourcing.csv'))[0];
  const batch={reference:'',rates:sampleRates,items:[item]};
  const changed=(fields:Partial<typeof item.input>)=>({...batch,items:[{...item,input:{...item.input,...fields}}]});
  const report=await routing(changed({dueDays:'2',subcontractRef:''}));
  expect(report.totalCents).toBeNull();
  expect(report.lines[0].decision?.candidates.every(c=>!c.admissible&&c.scores.length===0)).toBe(true);
  expect(()=>reply(report)).toThrow();
  for(const bad of [{dueDays:'-1'},{quantity:''},{material:''},{buyDays:'',subcontractDays:'0'}])
    expect((await routing(changed(bad))).totalCents).toBeNull();
  const policy={profile:'Local',library:defaultPolicy.library+'\nInstance Local = Rush with { allowSubcontract: false }'};
  expect((await routing({...batch,policy})).lines[0].basis).toBe('Buy');
  await expect(routing({...batch,policy:{...policy,profile:'Oops'}})).rejects.toThrow(/Unknown quote policy/);
});
