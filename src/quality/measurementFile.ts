import { digest } from './records';
import { workbook } from './workbook';

export type Purpose='first-article'|'crossed-gage'|'capability';
export interface Destination {purpose:Purpose;baseline:string;subject:string}
export interface SourceFile { name:string; sha256:string }
export const headers={
  'first-article':['Characteristic','Target','Reading (mm)'],
  'crossed-gage':['Part','Operator','Trial','Measurement'],
  capability:['Measurement']
};

export function delimited(text:string,sep:string,maxColumns=4) {
  const rows:string[][]=[];
  let row:string[]=[], field='', quoted=false, closed=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c!=='"') field+=c;
      else if(text[i+1]==='"'){field+='"';i++;}
      else {quoted=false;closed=true;}
    } else if(c===sep || c==='\n' || c==='\r'){
      row.push(field);field='';closed=false;
      if(row.length>maxColumns || rows.length>10000) throw new Error('Too many rows or columns. Use the template.');
      if(c!==sep){
        if(c==='\r' && text[i+1]==='\n') i++;
        rows.push(row);row=[];
      }
    } else if(c==='"' && !field && !closed) quoted=true;
    else if(closed || c==='"') throw new Error('Malformed quotes at row '+(rows.length+1));
    else field+=c;
  }
  if(quoted) throw new Error('Unclosed quote in measurement file.');
  if(row.length || field || closed) rows.push([...row,field]);
  return rows;
}

export function columnar(dest:Destination,rows:string[][]) {
  const [names,...data]=rows;
  return JSON.stringify({schema:'helios/measurements/1',...dest,units:'mm',
    columns:Object.fromEntries(names.map((name,i)=>[name,data.map(row=>row[i])]))},null,2);
}

function fromJson(text:string,dest:Destination):string[][] {
  const file=JSON.parse(text);
  if(file?.schema!=='helios/measurements/1' || file.purpose!==dest.purpose || file.units!=='mm')
    throw new Error('Choose the correct study type and millimetre measurement schema.');
  if(file.baseline!==dest.baseline || !dest.subject || file.subject!==dest.subject)
    throw new Error('Different revision or study. Download the matching JSON template.');
  const cols=file.columns;
  if(!cols || typeof cols!=='object' || Array.isArray(cols)) throw new Error('Expected named measurement columns.');
  const names=Object.keys(cols);
  const n=cols[names[0]]?.length;
  if(!n || n>10000 || names.length>4 || names.some(k=>!Array.isArray(cols[k]) || cols[k].length!==n))
    throw new Error('Use nonempty equal-length column arrays.');
  return [names,...Array.from({length:n},(_,i)=>names.map(k=>{
    const v=cols[k][i];
    if(typeof v==='string') return v;
    if(typeof v==='number' && Number.isFinite(v) && ['Trial','Measurement','Reading (mm)'].includes(k)) return String(v);
    throw new Error('Use strings for IDs and decimal values for readings at row '+(i+2));
  }))];
}

export function normalize(dest:Destination,table:string[][]) {
  if(table.length<2 || table.length>10001) throw new Error('Include a header and 1–10000 data rows.');
  const names=table[0].map(x=>x.trim());
  const fields=dest.purpose==='capability' && names.includes('Stream')?['Stream','Measurement']:headers[dest.purpose];
  const indexes=fields.map(name=>names.indexOf(name));
  if(names.length!==fields.length || indexes.includes(-1))
    throw new Error('Expected columns · '+fields.join(', ')+'. Verify units and study type.');
  const rows=table.slice(1).map((line,i)=>{
    if(line.length!==fields.length) throw new Error('Wrong column count at row '+(i+2));
    return indexes.map((index,j)=>{
      const raw=line[index], value=raw.trim();
      if(/[\u0000-\u001f]/.test(raw) || value.length>300 || /^[=@]/.test(value) ||
        (!value && fields[j]!=='Reading (mm)') || (dest.purpose==='capability' && value.includes(',')))
        throw new Error('Check '+fields[j]+' at row '+(i+2)+'. Use plain text IDs and decimal readings.');
      return value;
    });
  });
  return [fields,...rows];
}

export async function importFile(file:File,dest:Destination) {
  if(file.size>4*1024*1024 || !file.size) throw new Error('Choose a nonempty file up to 4 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const ext=file.name.split('.').pop()?.toLowerCase();
  if(!['csv','tsv','xlsx','json'].includes(ext??'')) throw new Error('Choose CSV, TSV, XLSX or columnar JSON.');
  const text=ext==='xlsx'?'':new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const table=normalize(dest,ext==='xlsx'?workbook(bytes):ext==='json'?fromJson(text,dest):delimited(text,ext==='csv'?',':'\t'));
  return {table,source:{name:file.name,sha256:await digest(bytes)},text:table.map(r=>r.join('\t')).join('\n')};
}
