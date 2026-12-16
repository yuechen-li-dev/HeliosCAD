import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { CharacteristicPlan } from '@aetheris/cad';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { baselineId, current, inspectionRows, stage, status, summary, validateReading, worksheet, type Reading } from './inspection';
import { archive, records, report, restore, save } from './records';

const plan: CharacteristicPlan = {
  schema:'aetheris/characteristics/1',
  items:['Diameter','Depth'].map((name,i)=>({
    item: { name, record:'Hole', kind:'size', suggestedMethod:'CMM', bundle:'A', featureId:'bore', targets:['A','B'],
      faces:[1,2], quantity:2, nominal:22, plus:.021, minus:0, basic:false, note:null, modifiers:[], zoneForm:null,
      zoneTolerance:null, datumReferences:[], requirement:{source:'Explicit',provenance:null,minimum:22,maximum:22.021} },
    source:'Overlay',review:null, sites:(i?['B','A']:['A','B']).map(target=>({target,faces:[target==='A'?1:2]})),
  })),
};
const rows = inspectionRows(plan);
const a: Reading = {operator:'Alex',method:'Caliper',instrument:'1',raw:'22.030',key:rows[0].key,comment:'',time:new Date().toISOString()};
const b = {...a,operator:'Bea',method:'AOI',raw:'22.021'};
const article = {serial:'001',reference:'R2',readings:[a,b],files:{}};

describe('first article',()=>{
  it('aligns by occurrence, preserving exact limits and the operator/method pair',()=>{
    expect(stage(rows,rows[0],'22.01\t22.02\n22.03\t22.04','TSV').map(x=>x.row.target)).toEqual(['A','A','B','B']);
    expect(stage(rows,rows[0],'Target,Depth,Diameter\nB,22,22.001\nA,22.010,22.009','CSV')[0].row).toBe(rows[2]);
    const sheet = worksheet(rows).replace('Depth\tA\t','Depth\tA\t22.01');
    expect(stage(rows,rows[0],sheet,'TSV')).toEqual([{row:rows[3],raw:'22.01'}]);
    expect(status(rows[0],b)).toBe('In limits');
    expect(status(rows[0],{...b,raw:'22.021000001'})).toBe('Above');
    expect(status(rows[0],{...b,raw:'22'})).toBe('In limits');
    const readings=[a,b,{...b,operator:'Alex',method:'Ruler'}];
    expect(current(readings).get(a.key)?.size).toBe(3);
    expect(summary(rows[0],current(readings).get(a.key))).toBe('Outside');
    expect(()=>validateReading(rows[0],a,a)).toThrow(/correction/);
    const revised = {...a,raw:'22.001',comment:'Transcription'};
    validateReading(rows[0],revised,a);
    expect(summary(rows[0],current([...readings,revised]).get(a.key))).toBe('In limits');
  });
  it('rejects ambiguous mappings and malformed pastes',()=>{
    for (const input of ['22,5','1e12','1\n2\n3','1\t2\n3','=1','1\t','Target\tDepth\nB\t1\nB\t2','Target\tX\nB\t1'])
      expect(()=>stage(rows,rows[0],input,'TSV')).toThrow();
    expect(()=>inspectionRows({...plan,items:[...plan.items,...plan.items]})).toThrow(/Ambiguous/);
    expect(inspectionRows({...plan,items:[{...plan.items[0],review:'resolve sites',sites:[]}]})[0].limits).toBeNull();
  });
  it('retains audit input, escapes exports and rejects altered data or a stale revision',async()=>{
    const run = {...article, reference:'<img>',readings:[{...a,comment:'=1'},b]};
    const result = report(rows,run,'part','hash');
    expect(result.html).not.toContain('<img>');
    expect(result.csv).toContain("'=1");
    const bytes = new Uint8Array(await (await archive(plan,rows,run,'part','hash')).arrayBuffer());
    expect(await restore(bytes,'hash',plan,rows)).toEqual(run);
    await expect(restore(bytes,'stale',plan,rows)).rejects.toThrow(/revision/);
    const zip = unzipSync(bytes);
    expect(strFromU8(zip['results.csv'])).toContain('AOI');
    zip['inspection.json'][1] ^= 1;
    await expect(restore(zipSync(zip),'hash',plan,rows)).rejects.toThrow(/checksum/);
  });
  it('isolates revisions and serials and rejects concurrent replacements',async()=>{
    const id = (source:string) => baselineId({root:'p',documents:{p:source}},plan);
    const original = await records(await id('rev1'));
    const saved = await save(original,article,true);
    await expect(save(original,article,true)).rejects.toThrow(/Another tab/);
    await save(saved,{...article,serial:'002'},true);
    expect((await records(await id('rev1'))).articles).toHaveLength(2);
    expect((await records(await id('rev2'))).articles).toHaveLength(0);
  });
});
