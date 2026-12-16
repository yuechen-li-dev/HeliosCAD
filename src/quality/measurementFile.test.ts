import {expect,it} from 'vitest';
import {strToU8,zipSync} from 'fflate';
import {columnar, importFile, normalize, type Destination} from './measurementFile';
import {workbook} from './workbook';
const dest:Destination={purpose:'crossed-gage',baseline:'one',subject:'trial'};
const rows=[['Part','Operator','Trial','Measurement'],['001','A','1','22.0080']];
function read(text:string,ext:string,scope=dest){
  const bytes=strToU8(text);
  return importFile({name:'file.'+ext,size:bytes.length,arrayBuffer:async()=>bytes.buffer} as File,scope);
}

it('maps named CSV and TSV columns and keeps measurement precision and part identity',async()=>{
  const a=await read('\ufeff"Measurement",Operator,Part,Trial\r\n22.0080,A,"001",1\r\n','csv');
  expect(a.table).toEqual(rows);
  expect(a.source.sha256).toHaveLength(64);
  expect((await read(a.text,'tsv')).table).toEqual(rows);
  await expect(read('Part,Operator,Trial,Measurement\n1,A,1,"2','csv')).rejects.toThrow(/quote/);
  expect(()=>normalize(dest,[rows[0],['a','b','1','=4']])).toThrow(/Measurement/);
});

it('round-trips pinned columnar JSON and rejects foreign revisions, units and malformed data',async()=>{
  const json=columnar(dest,rows);
  expect((await read(json,'json')).table).toEqual(rows);
  for(const scope of [{...dest,baseline:'B'},{...dest,subject:'other'}])
    await expect(read(json,'json',scope)).rejects.toThrow(/revision/);
  const obj=JSON.parse(json);
  for(const change of [{units:'inch'},{purpose:'capability'},{columns:{...obj.columns,Trial:[]}},
    {columns:{...obj.columns,Part:[1]}},{columns:{...obj.columns,Extra:['x']}}])
    await expect(read(JSON.stringify({...obj,...change}),'json')).rejects.toThrow();
});

function book(extra='',sheet=''){
  return zipSync({
    'xl/workbook.xml':strToU8('<workbook xmlns:r="urn:rel"><sheets><sheet r:id="a"/>'+sheet+'</sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':strToU8('<Relationships><Relationship Id="a" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml':strToU8('<sst><si><t>Measurement</t></si></sst>'),
    'xl/worksheets/sheet1.xml':strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row>'+
      '<row r="2"><c r="A2">'+extra+'<v>22.008</v></c></row></sheetData></worksheet>'),
  });
}

it('reads the stored scalar and refuses formulas even if cached, or an extra worksheet',()=>{
  expect(workbook(book())).toEqual([['Measurement'],['22.008']]);
  expect(()=>workbook(book('<f>22+0.008</f>'))).toThrow(/formulas/);
  expect(()=>workbook(book('','<sheet r:id="b"/>'))).toThrow(/exactly one/);
});
