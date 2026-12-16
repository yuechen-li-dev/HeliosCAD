import 'fake-indexeddb/auto';
import {expect,it} from 'vitest';
import type {CapabilityResult,CapabilityStudy} from '@aetheris/cad';
import type { Run } from './capability';
import type { Row } from './inspection';
import { records } from './records';
import { checkCitation,cite,eligible,fingerprint,verifyRun,withdraw } from './dfm';

const row={key:'A',target:'bore',item:{name:'Size'},limits:[22,22.021]} as Row;
const run:Run={
  schema:'helios/normal-capability/1',name:'Run A',time:'2026-01-01T00:00:00Z',baseline:'revA',key:'A',
  characteristic:'Size · bore',process:'Mill 1',lot:'L1',policyName:'Policy 1',raw:'22.001',
  study:{lower:22,upper:22.021} as CapabilityStudy,
  result:{decision:'Meets policy',holds:[]} as unknown as CapabilityResult
};

it('refuses unrelated sites, revised limits, independent runs, holds or changed kernel judgments',async()=>{
  const data=await records(run.baseline);
  expect(eligible(run,run.baseline,[row])).toBe('');
  expect(eligible(run,'B',[row])).toMatch(/revision/);
  expect(eligible(run,run.baseline,[{...row,key:'B'}])).toMatch(/site/);
  expect(eligible(run,run.baseline,[{...row,limits:[22,22.01]}])).toMatch(/limits/);
  expect(eligible({...run,key:null},run.baseline,[row])).toMatch(/Independent/);
  expect(eligible({...run,result:{...run.result,decision:'Hold'}},run.baseline,[row])).toMatch(/policy/);
  await expect(verifyRun(run,data,[row],async()=>({...run.result,decision:'Hold'}))).rejects.toThrow(/differs/);
  await expect(verifyRun(run,data,[row],async()=>({...run.result,mean:22}))).rejects.toThrow(/differs/);
});

it('checks timestamps, content, scope and withdrawal without modifying the original study',async()=>{
  const data=await records(run.baseline,d=>({...d,capabilityRuns:[run]}));
  const hash=await verifyRun(run,data,[row],async()=>run.result);
  const job={hash:'job A',label:'M1'};
  const expiry=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
  const issue=(date:string)=>cite(data,run,hash,job,'JD','Bore finish',date);
  await expect(issue('2020-01-01')).rejects.toThrow(/future/);
  const updated=await issue(expiry);
  await expect(issue(expiry)).rejects.toThrow(/changed/);
  const c=updated.citations![0];
  expect(checkCitation(c,run,hash,job)).toBe('Current');
  expect(checkCitation(c,run,hash,job,Date.parse(c.expires))).toBe('Expired');
  expect(checkCitation(c,run,hash,null)).toBe('Scope mismatch');
  expect(checkCitation(c,run,hash,{...job,hash:'job B'})).toBe('Scope mismatch');
  expect(checkCitation(c,run,await fingerprint({...run,lot:'X'}),job)).toBe('Scope mismatch');
  expect(()=>withdraw(updated,c,' ')).toThrow(/reason/);
  const withdrawn=await withdraw(updated,c,'New fixture');
  expect(checkCitation(withdrawn.citations![0],run,hash,job)).toBe('Withdrawn');
  expect(withdrawn.capabilityRuns).toEqual([run]);
});
