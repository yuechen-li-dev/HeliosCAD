import { expect, it } from 'vitest';
import type { AssemblyBom } from '@aetheris/cad';
import { table } from '../quote/intake';
import { estimate, sampleRates } from '../quote/estimate';
import { partsCsv } from './partsCsv';

const bill: AssemblyBom = {
  schema:'aetheris/bom/1', name:'Gearset', structure:[], provisional:true,
  items:[{item:1,definition:'pin',definitionName:'=Pin,"M3"',description:'Pin',quantity:3,
    occurrences:['a','b','c'],unsupported:false}]
};

it('feeds order totals back into quotes, protecting spreadsheet users and preserving missing materials',()=>{
  const csv=partsCsv(bill,2);
  expect(csv).toContain('"\u0027=Pin,""M3"""');
  const items=table(csv);
  expect(items[0].input).toMatchObject({part:"'=Pin,\"M3\"", quantity:'6', material:'Unspecified'});
  expect(items[0].source).toContain('Provisional STEP');
  expect(estimate({items,reference:'',rates:sampleRates}).totalCents).toBeNull();
  expect(()=>table(csv.replace('"6"','"7"'))).toThrow(/total quantities/);
});

it('accepts a CLI parts list and uses the supplier revision',()=>{
  const csv='Item,Part number,Revision,Description,Material,Qty,Definition,Status\r\n1,"PN-17","B","Pin","Steel",3,"pin",Compiled\r\n';
  expect(table(csv)[0].input).toMatchObject({part:'PN-17 Rev B',quantity:'3',material:'Steel'});
});
