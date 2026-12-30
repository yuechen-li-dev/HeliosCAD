import { customerPricing } from './quotation';
import {expect,it} from 'vitest';
import type {DisplayMesh} from '@aetheris/cad';
import {estimate,emptyLine,price,reply,sampleRates,type Item} from './estimate';
import {measureShape} from './geometry';
import {request} from './intake';

const box=[
  [0,2,1,0,3,2], [4,5,6,4,6,7], [0,1,5,0,5,4],
  [1,2,6,1,6,5], [2,3,7,2,7,6], [3,0,4,3,4,7],
];
function solid(faces=box) {
  const positions=[0,0,0,10,0,0,10,20,0,0,20,0,0,0,30,10,0,30,10,20,30,0,20,30];
  const indices=faces.flat();
  let offset=0;
  const ranges=faces.map((face,i)=>{
    const startTriangle=offset;
    offset+=face.length/3;
    return {surfaceKind:'Plane',faceId:String(i),startTriangle,triangleCount:face.length/3};
  });
  return {schema:'aetheris/display-mesh/1',units:'mm',definitions:[{positions,indices,ranges}],occurrences:[{}],
    importedAsset:{qualification:{geometryStatus:'Qualified',displayStatus:'Complete',
      boundFaces:faces.length,displayedFaces:faces.length}}} as unknown as DisplayMesh;
}
it('measures occupied volume and stock faces independently of repeated vertices at seams',()=>{
  const s=measureShape(solid([[...box[0],0,0,1],...box.slice(1)]));
  expect(s.volumeMm3).toBeCloseTo(6000);
  expect(s.boundsMm).toEqual([10,20,30]);
  expect(s.areaMm2.flat).toBe(2200);
  expect(s.envelopeFlatMm2).toBe(2200);
  expect(s.collapsedTriangles).toBe(1);
});
it('rejects missing, reversed, collapsed and unqualified faces',()=>{
  expect(()=>measureShape(solid(box.slice(1)))).toThrow(/Open/);
  expect(()=>measureShape(solid([[...box[0]].reverse(),...box.slice(1)]))).toThrow(/wound/);
  expect(()=>measureShape(solid([[0,0,1],...box.slice(1)]))).toThrow(/no area/);
  expect(()=>measureShape({...solid(),importedAsset:null})).toThrow(/qualified/);
});
const shape=measureShape(solid());
const part:Item={source:'supplier',input:{...emptyLine,part:'Housing',quantity:'20',material:'Carbon steel'},
  evidence:{file:'Housing.stp',sha256:'test',shape,error:'CAM unavailable'}};
const batch={items:[part],rates:sampleRates,reference:'test'};
it('prices three scenarios consistently with cost drivers and explicit limits in the reply',()=>{
  const report=estimate(batch);
  const {range,amount}=report.lines[0];
  expect(range!.low.lotCents).toBeLessThan(amount!.lotCents);
  expect(range!.high.lotCents).toBeGreaterThan(amount!.lotCents);
  expect(range!.drivers.reduce((s,d)=>s+d.lotUsd,0)).toBeCloseTo(amount!.costUsd.run);
  expect(report.totalRange?.low).toEqual(range!.low.unitCents*20);
  expect(reply(report)).toContain('Planning range only');
  const prices=customerPricing(report);
  expect(prices.range).toBe(true);
  expect(prices.total).toContain(' – ');
  expect(prices.lines[0].amount).toBe(prices.total);
  expect(reply(report)).not.toContain('roughing');
  expect(estimate(request(JSON.stringify(report),'saved')).totalCents).toBeNull();
});
it('widens the band on freeform surfaces and respects explicit cost and time overrides',()=>{
  const evidence={...part.evidence!,shape:{...shape,areaMm2:{flat:0,round:0,complex:2200},envelopeFlatMm2:0,envelopeFaces:0}};
  const result=price({...part,evidence},sampleRates);
  expect(result.range?.confidence).toBe('Low');
  expect(result.range?.drivers[0].name).toBe('complex');
  expect(result.range!.high.lotCents).toBeGreaterThan(price(part,sampleRates).range!.high.lotCents);
  const input={...part.input,cycleMinutes:'17',setups:'3'};
  expect(price({...part,input},sampleRates).range?.high.minutes).toBe(17);
  expect(price({...part,input:{...input,blankUsd:'8'}},sampleRates)).toMatchObject({basis:'Manual',range:undefined});
  expect(price({...part,input:{...input,material:'PEEK'}},sampleRates).amount).toBeNull();
  expect(price(part,{...sampleRates,roughCm3Min:'0'}).amount).toBeNull();
});
it('keeps CAM and manual lines fixed in mixed range totals and blocks incomplete batches',()=>{
  const fixed={...part,input:{...part.input,part:'Other',cycleMinutes:'5',blankUsd:'4'}};
  const report=estimate({...batch,items:[part,fixed]});
  expect(report.totalRange?.high).toEqual(report.lines[0].range!.high.lotCents+report.lines[1].amount!.lotCents);
  const rejected=estimate({...batch,items:[part,{...fixed,issue:'Invalid'}]});
  expect(rejected.totalRange).toBeUndefined();
  expect(()=>reply(rejected)).toThrow();
});
