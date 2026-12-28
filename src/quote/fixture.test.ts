import { expect, it } from 'vitest';
import { estimate, emptyLine, reply, sampleRates, type Item } from './estimate';
import { readFixture, reuseSchema } from './fixture';
import { ingest, modes, request } from './intake';

const hash='b'.repeat(64);
function receipt(decision:string) {
  return JSON.stringify({schema:reuseSchema,originalStepSha256:'a'.repeat(64),stepSha256:hash,
    shopSha256:'c'.repeat(64),profile:'Production',mount:'ReviewMount',
    review:{decision,reason:'Check seating',outstanding:[],clearanceMm:0.5,newFeedMinutes:10,
      reuseFeedMinutes:decision==='Keep'?0:10,jaws:['FixedJaw','MovingJaw'].map(jaw=>({
        jaw,contactMm2:50,supportedSeatMm2:35,backWallMm:12,cutMm:decision==='Recut'?0.3:0,
        missingMm:decision==='Replace'?1:0,recutVolumeMm3:decision==='Recut'?4:0}))}});
}
const item:Item={source:'STEP',input:{...emptyLine,part:'Plate',quantity:'10',jawBlanksUsd:'60'},
  evidence:{file:'Plate.step',sha256:hash,plan:{stockMm:[80,50,15],feedMinutes:2,setups:2,tools:[],revision:'A',holding:modes[0]}}};
const quote=(line:Item)=>estimate({items:[line],reference:'test',rates:{...sampleRates,hourly:'60',minimumLot:'0',marginPercent:'0'}});
const attach=(text:string,prior=[item])=>ingest([new File([text],'reuse.json')],async()=>{throw Error('unexpected kernel')},modes[0],()=>{},prior);

it.each([['Keep',0,70],['Recut',10,60],['Replace',70,0]] as const)('charges %s once per lot before margin',async(decision,cost,saved)=>{
  const {items}=await attach(receipt(decision));
  const report=quote(items[0]);
  expect(report.lines[0].jaws).toEqual({replacement:70,selected:cost,saved});
  expect(report.lines[0].amount?.costUsd.jaws).toBe(cost);
  expect(reply(report)).not.toMatch(/seating|ReviewMount|jaw|saved/i);
  const savedLine=request(JSON.stringify(report),'saved').items[0];
  expect(quote(savedLine).totalCents).toBeNull();
  expect(savedLine.fixture).toBeUndefined();
  const buy=quote({...items[0],input:{...item.input,route:'buy',packUsd:'5',supplierRef:'pack'}});
  expect(buy.lines[0].amount?.costUsd.jaws).toBeUndefined();
  expect(buy.lines[0].jaws).toBeUndefined();
});

it('requires matching STEP, unambiguous evidence and shop costs',async()=>{
  expect(quote(item).totalCents).toBeNull();
  const good=receipt('Recut');
  await expect(attach(good.replace(hash,'d'.repeat(64)))).rejects.toThrow(/matching revised/);
  await expect(attach(good,[item,item])).rejects.toThrow(/exactly one/);
  const line=(await attach(good)).items[0];
  await expect(attach(good,[line])).rejects.toThrow(/Duplicate/);
  expect(quote({...line,input:{...item.input,jawBlanksUsd:''}}).totalCents).toBeNull();
  expect(()=>readFixture(good.replace('"missingMm":0','"missingMm":2'))).toThrow(/Invalid/);
  expect(()=>readFixture(good.replace('"reuseFeedMinutes":10','"reuseFeedMinutes":1'))).toThrow(/Invalid/);
});
