import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {kernel} from '../test/kernel';
import {estimate,sampleRates} from './estimate';
import {ingest,modes,request} from './intake';

it('matches a list to a real Production plan and isolates a refused STEP',async()=>{
  const read=(name:string)=>readFileSync('fixtures/cam/'+name,'utf8');
  const files=[new File([read('Plate-A.step')],'Plate-A.step'),new File(['not STEP'],'Rejected.stp'),
    new File([read('rfq.csv')],'rfq.csv')];
  const {items}=await ingest(files,kernel,modes[0],()=>{});
  const report=estimate({reference:'Demo',items,rates:sampleRates});
  expect(report.lines).toHaveLength(3);
  expect(report.lines[0].evidence?.plan?.stockMm).toEqual([68,40,13]);
  expect(report.lines[0].amount?.quantity).toBe(25);
  expect(report.lines[0].amount?.minutes).toBeGreaterThan(0);
  expect(report.lines[2].evidence?.error).toBeTruthy();
  expect(report.priced).toBe(1);
  expect(report.totalCents).toBeNull();
  const saved=request(JSON.stringify(report),'saved').items;
  const restored=await ingest([files[0]],kernel,modes[1],()=>{},saved);
  expect(restored.items[0].evidence?.plan).toEqual(items[0].evidence?.plan);
  const revision=new File([read('Plate-B.step')],'Plate-A.step');
  const next=await ingest([revision],kernel,modes[0],()=>{},items);
  expect(next.items[0].issue).toMatch(/revision mismatch/);
  expect(estimate({...report,items:next.items}).priced).toBe(0);
});

it('estimates a refused profile from its mesh and keeps CAM authoritative for the bonded setup',async()=>{
  const profile=new File([readFileSync('fixtures/cam/Profile.step','utf8')],'Profile.step');
  const check=async(mode:typeof modes[number])=>{
    const {items}=await ingest([profile],kernel,mode,()=>{});
    return estimate({reference:'Profile',rates:sampleRates,items}).lines[0];
  };
  const rough=await check(modes[0]);
  expect(rough.evidence?.error).toBeTruthy();
  expect(rough.basis).toBe('Geometry');
  expect(rough.evidence?.shape?.boundsMm).toEqual([80,50,12]);
  expect(rough.range!.low.lotCents).toBeLessThan(rough.range!.high.lotCents);
  const planned=await check(modes[2]);
  expect(planned.basis).toBe('CAM feed');
  expect(planned.range).toBeUndefined();
  expect(planned.amount!.minutes).toBeGreaterThan(0);
});
