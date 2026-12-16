import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { currentReadings, pasteStudy, required, schedule, slotKey, storeStudy, studyInput, validateStudy, type Study } from './gage';
import { records, save } from './records';

const s:Study={
  schema:'helios/crossed-gage/1', baseline:'revision-05', name:'First study', target:null,
  characteristic:'Shaft diameter', tolerance:0.02, method:'Micrometer', gage:'M-1', details:'',
  parts:Array.from({length:10},(_,i)=>String(i+1)),operators:['A','B','C'],trials:2,
  keepInteraction:false,seed:12345,events:[]
};
const slots=schedule(s);
const header='Operator,Trial,Measurement,Part';
const sheet=slots.map(x=>[x.operator,x.trial,'15.002',x.part].join(','));
const events=pasteStudy(s,[header,...sheet].join('\n'));

it('randomizes all parts once within each replicate and resumes the seeded sequence',()=>{
  expect(schedule(JSON.parse(JSON.stringify(s)))).toEqual(slots);
  expect(required(s)).toBe(60);
  expect(new Set(slots.map(slotKey)).size).toBe(60);
  expect(schedule({...s,seed:123})).not.toEqual(slots);
  for(let i=0;i<60;i+=10){
    const group=slots.slice(i,i+10);
    expect(new Set(group.map(x=>x.part))).toEqual(new Set(s.parts));
    expect(new Set(group.map(x=>[x.operator,x.trial].join('/'))).size).toBe(1);
  }
});

it('never imputes the 60th observation or accepts malformed spreadsheet rows',()=>{
  const partial={...s,events:events.slice(1)};
  expect(()=>studyInput(partial)).toThrow('Missing part '+events[0].part);
  expect(()=>pasteStudy(partial,header+'\n'+sheet[1])).toThrow(/already measured/);
  for(const line of ['A,1,0,1\nA,1,0,1','A,0,1,1','A,1, ,2','D,2,4,1','B,1,=2,3','B,3,1.0,1']){
    expect(()=>pasteStudy(s,header+'\n'+line)).toThrow(/Line/);
  }
  expect(studyInput({...s,events}).readings).toHaveLength(60);
});

it('restores only valid revision-bound studies and keeps originals behind reasoned corrections',()=>{
  const study={...s,events:[...events,{...events[0],raw:'15.004',reason:'Reversed digits'}]};
  validateStudy(study,s.baseline,[]);
  expect(currentReadings(study).size).toBe(60);
  expect(studyInput(study).readings[0].value).toBe(15.004);
  expect(study.events[0].raw).toBe('15.002');
  expect(()=>validateStudy(study,'other',[])).toThrow(/revision/);
  expect(()=>validateStudy({...s,events:[...events,events[0]]},s.baseline,[])).toThrow(/correction/);
  expect(()=>validateStudy({...s,target:'no-such-PMI'},s.baseline,[])).toThrow(/changed/);
  expect(()=>validateStudy({...s,operators:['a','A']},s.baseline,[])).toThrow(/distinct/);
  expect(()=>validateStudy({...s,method:'Visual'},s.baseline,[])).toThrow(/method/);
});

it('shares optimistic concurrency with FAI and preserves both records',async()=>{
  const data=await records(s.baseline);
  const created=await storeStudy(data,s,[],true);
  const article={serial:'FA-1',reference:'',readings:[],files:{}};
  const updated=await save(created,article,true);
  expect(updated.studies).toEqual([s]);
  await expect(storeStudy(created,{...s,events},[],false)).rejects.toThrow(/Another tab/);
  await expect(storeStudy(updated,s,[],true)).rejects.toThrow(/already exists/);
  const next=await storeStudy(updated,{...s,events},[],false);
  expect(next.articles).toEqual([article]);
  expect(next.studies?.[0].events).toEqual(events);
});
