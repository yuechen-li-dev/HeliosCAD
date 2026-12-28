import { unzipSync } from 'fflate';

// Values-only OOXML subset. Resolve the single sheet through its relationship,
// preserve empty addresses and reject formulas even if a cached value exists.
export function workbook(bytes:Uint8Array, layout:'measurement'|'rfq'='measurement'):string[][] {
  let total=0;
  const names=new Set<string>();
  const files=unzipSync(bytes,{filter(entry){
    total+=entry.originalSize;
    if(total>12*1024*1024 || names.size>=256 || names.has(entry.name) ||
      /vbaProject|externalLinks|macrosheets|embeddings/i.test(entry.name))
      throw new Error('Choose a small values-only workbook without macros, external links or embedded files.');
    names.add(entry.name);
    return /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml|sharedStrings\.xml|styles\.xml)$/.test(entry.name);
  }});
  function xml(name:string) {
    const buffer=files['xl/'+name];
    if(!buffer) throw new Error('Missing Excel worksheet data. Export a single worksheet as CSV.');
    const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);
    if(/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('Unsupported XML declarations.');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(doc.querySelector('parsererror')) throw new Error('Invalid worksheet XML.');
    return doc;
  }
  const all=(node:Document|Element,tag:string)=>Array.from(node.getElementsByTagNameNS('*',tag));
  const sheets=all(xml('workbook.xml'),'sheet');
  if(sheets.length!==1 || !['visible',null].includes(sheets[0].getAttribute('state')))
    throw new Error('Use exactly one visible worksheet.');
  const id=sheets[0].getAttribute('r:id');
  const relations=all(xml('_rels/workbook.xml.rels'),'Relationship').filter(r=>r.getAttribute('Id')===id);
  const path=relations[0]?.getAttribute('Target')?.replace(/^\/xl\//,'');
  if(!id || relations.length!==1 || !path || !/^worksheets\/sheet\d+\.xml$/.test(path))
    throw new Error('Unsupported worksheet reference.');
  const doc=xml(path);
  if(all(doc,'f').length || all(doc,'mergeCell').length || all(doc,'autoFilter').length ||
    [...all(doc,'row'),...all(doc,'col')].some(e=>['1','true'].includes(e.getAttribute('hidden')??'')))
    throw new Error('Remove formulas, merged cells, filters and hidden rows or columns. Paste values into a clean sheet.');
  const text=(e:Element)=>all(e,'t').map(t=>t.textContent).join('');
  const strings=files['xl/sharedStrings.xml']?all(xml('sharedStrings.xml'),'si').map(text):[];
  const styleDoc=files['xl/styles.xml']?xml('styles.xml'):null;
  const formats=new Set([0,1,2,3,4,49]);
  if(styleDoc) for(const format of all(styleDoc,'numFmt')){
    if(/^0\.[0#]{1,9}$/.test(format.getAttribute('formatCode')??'')) formats.add(Number(format.getAttribute('numFmtId')));
  }
  const xf=styleDoc && all(styleDoc,'cellXfs')[0];
  const styles=xf?all(xf,'xf').map(x=>Number(x.getAttribute('numFmtId'))):[0];
  const rows:string[][]=[];
  for(const row of all(doc,'row')){
    const position=Number(row.getAttribute('r'));
    if(layout==='rfq' && position<=10001) while(rows.length+1<position) rows.push([]);
    if(position!==rows.length+1 || rows.length>10000)
      throw new Error('Start at A1 and remove gaps between worksheet rows.');
    const line:string[]=[];
    for(const cell of all(row,'c')){
      const ref=cell.getAttribute('r')??'';
      const address=(layout==='rfq'?/^([A-Z])([1-9]\d*)$/:/^([A-D])([1-9]\d*)$/).exec(ref);
      if(!address || Number(address[2])!==rows.length+1) throw new Error('Unexpected Excel cell '+ref+'. Use the template columns only.');
      const index=address[1].charCodeAt(0)-65;
      if(index<line.length) throw new Error('Duplicate or unordered cell '+ref);
      while(line.length<index) line.push('');
      let value=all(cell,'v')[0]?.textContent??'';
      const type=cell.getAttribute('t')??'n';
      if(type==='inlineStr') value=text(cell);
      else if(type==='s'){
        if(!/^\d+$/.test(value) || strings[+value]===undefined) throw new Error('Invalid text reference at '+ref);
        value=strings[+value];
      } else if(type!=='n' || (value!=='' && !formats.has(styles[Number(cell.getAttribute('s'))]))) {
        throw new Error('Use plain decimal numbers or text at '+ref+'. Dates, errors and custom formats are unsupported.');
      }
      line.push(value);
    }
    if(rows.length) while(line.length<rows[0].length) line.push('');
    rows.push(line);
  }
  return rows;
}
