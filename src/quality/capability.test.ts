import {expect,it} from 'vitest';
import {parseReadings,readStudy} from './capability';

it('preserves subgroup order and explicit streams across spreadsheet inputs',()=>{
  const expected=[1,3,2,4].map(value=>({value,stream:'M1'}));
  expect(parseReadings('1\t3\r\n2\t4\r\n',2,'M1')).toEqual(expected);
  expect(parseReadings('Measurement\n1\n3\n2\n4',2,'M1')).toEqual(expected);
  expect(parseReadings('Stream,Measurement\nM1,1\nM2,2',1,'Lab')).toEqual([{stream:'M1',value:1},{stream:'M2',value:2}]);
});

it('blocks gaps, censored readings, partial groups and unexpected columns',()=>{
  for(const raw of ['1\n2\n\n4','1\t2\n3\t<4','1,2\n3','1\n2\n3','1\n2','1\t2\t3\n1\t2\t3','1,2\n3,=4']){
    expect(()=>parseReadings(raw,2,'M1')).toThrow();
  }
});

it('keeps an omitted limit distinct from a real zero and defaults to unreviewed',()=>{
  const form=new FormData();
  for(const [k,v] of Object.entries({name:'Study',process:'Machine',lot:'A',size:'1',characteristic:'Length',upper:'0',
    policyName:'test v1',minimumCount:'100',minimumIndex:'1.33',raw:'-1\n-2\n-3'})) form.set(k,v);
  const s=readStudy(form,'rev');
  expect(s.study).toMatchObject({lower:null,upper:0,distributionReviewed:false,independent:false,ordered:false,resolution:null});
  form.delete('upper');
  expect(()=>readStudy(form,'rev')).toThrow(/limit/);
});
