import { bomHeader, purchasingHeader } from '../bom/partsCsv';
import type { Aetheris } from '@aetheris/cad';
import { importedProject, isStep, stepTextSha256 } from '../app/localProject';
import { runPlate, settings } from '../cam/plateReview';
import { recoverShape } from './geometry';
import { product } from './process';
import { delimited } from '../quality/measurementFile';
import { workbook } from '../quality/workbook';
import { defaultPolicy, emptyBreak, emptyLine, sampleRates, type Batch, type Evidence, type Item, type Line } from './estimate';
import { readFixture, reuseSchema } from './fixture';
import { providerOf, type ExchangeFile } from '../desktop/exchange';

export const modes = ['Vise · one setup','Vise · flip','Bonded profile'] as const;
export type Mode = typeof modes[number];
const stem=(name:string)=>name.trim().replace(/\.(step|stp|sat|smt|x_t|x_b)$/i,'').toLowerCase();
const message=(e:unknown)=>e instanceof Error?e.message:String(e);

export async function plan(worker:Aetheris,name:string,text:string,mode:Mode):Promise<Evidence> {
  const sha256=await stepTextSha256(text), metadata=product(name,text);
  try {
    const opts={...settings,shopProfile:'Production',flip:mode===modes[1],bonded:mode===modes[2]};
    const {baseline:b}=await runPlate(worker,importedProject(name,text,sha256),opts,undefined,undefined,()=>{});
    const stockMm=[b.blank.width,b.blank.depth,b.blank.top-b.blank.bottom];
    const times=b.setups.map(s=>s.process.timing.feedMinutes);
    if(![...stockMm,...times].every(n=>Number.isFinite(n)&&n>0)) throw Error('No usable stock or feed time.');
    return {file:name,sha256,product:metadata,plan:{stockMm,feedMinutes:times.reduce((a,n)=>a+n,0),
      setups:b.setups.length,tools:b.tools,revision:b.revision,holding:mode}};
  } catch(e) {
    const refusal={file:name,sha256,product:metadata,error:mode+' · '+message(e)};
    try { return {...refusal,shape:await recoverShape(worker,name,text,sha256)}; }
    catch(importError) { return {...refusal,geometryError:message(importError)}; }
  }
}

const columns:Record<keyof Line,string[]>={
  supplierName:['supplier','suppliername','vendor'],supplierPart:['supplierpart','supplierpn','sku'],
  supplierContact:['suppliercontact'],drawingRev:['drawingrevision','drawingrev'],
  part:['part','partnumber','partno','pn','file','filename','step','drawing','item','零件号','图号','文件名'],
  quantity:['quantity','qty','pcs','数量','qtypcs'],material:['material','alloy','材质','材料'],
  blankUsd:['blankusd','stockusd','blankcostusd'], cycleMinutes:['cycleminutes','cyclemin','runmin','runminutes'],
  setups:['setups','setupcount'],extraUsd:['extrausd','extralotusd'], notes:['notes','remarks','description','备注'],
  jawBlanksUsd:['jawblanksusd','jawpairusd'],
  route:['route','makeorbuy'],packUsd:['packusd'],packSize:['packsize'],supplierRef:['supplierref'],
  subcontractUsd:['subcontractusd'],subcontractRef:['subcontractref'],makeDays:['makedays'],buyDays:['buydays'],
  subcontractDays:['subcontractdays'],dueDays:['duedays'],
};
const field=(s:string)=> (Object.keys(columns) as (keyof Line)[]).find(k=>columns[k].includes(s.toLowerCase().replace(/[\s_.#/$()-]/g,'')));
export function fromRows(rows:string[][],file:string):Item[] {
  const head=rows.findIndex(r=>r.some(s=>field(s)==='part') && r.filter(s=>field(s)).length>=2);
  if(head<0) throw Error('Include a Part or File header with Qty, Material or CycleMinutes.');
  // Both Aetheris and Helios BOMs include an item ordinal and a part
  // number. Neither the ordinal nor a blank supplier number is a part name.
  const format=rows[head].join(',');
  const sourcing=format===purchasingHeader;
  const scaled=format===bomHeader||sourcing;
  if (scaled || format==='Item,Part number,Revision,Description,Material,Qty,Definition,Status') {
    const parts=rows.slice(head+1).filter(row=>row.some(s=>s.trim()));
    if(!parts.length) throw Error('No parts in this bill of materials.');
    return parts.map(row=>{
      const [id,sku,rev,description,material,per]=row;
      const qty=scaled?row[7]:per;
      if(row.length!==rows[head].length || !/^[1-9]\d*$/.test(qty) || !Number.isSafeInteger(Number(qty)) ||
        (scaled && (!/^[1-9]\d*$/.test(per) || !/^[1-9]\d*$/.test(row[6]) || Number(per)*Number(row[6])!==Number(qty))))
        throw Error('Check per-assembly and total quantities for BOM item '+id+'.');
      const part=[sku.trim()||description.replace(/\s+/g,' ').trim(),rev?'Rev '+rev:''].filter(Boolean).join(' ');
      const status=row[scaled?9:7];
      const notes=[description,row[scaled?8:6],status].join(' · ');
      const supplier=sourcing?{supplierName:row[10],supplierPart:row[11],supplierContact:row[12]}:{};
      return {source:file+' · item '+id+' · '+status, input:{...emptyLine,...supplier,part,quantity:qty,material:material.trim()||'Unspecified',notes}};
    });
  }
  const keys=rows[head].map(field);
  const known=keys.filter(Boolean);
  if(new Set(known).size!==known.length) throw Error('Multiple columns map to the same field. Keep one of each.');
  const items:Item[]=[];
  rows.slice(head+1).forEach((row,index)=>{
    if(!row.some(s=>s.trim()))return;
    const input={...emptyLine}, notes:string[]=[];
    row.forEach((s,j)=>{
      const k=keys[j];
      if(k) input[k]=s.trim() || emptyLine[k];
      else if(s.trim()) notes.push((rows[head][j]||'Column '+(j+1))+' = '+s.trim());
    });
    input.notes=[input.notes,...notes].filter(Boolean).join(' · ');
    items.push({input,source:file+' · row '+(head+2+index)});
  });
  if(!items.length) throw Error('No part rows after the header.');
  return items;
}
export function table(text:string,file='Pasted rows') {
  const sep=['\t',',',';'].find(c=>text.split(/\r?\n/).some(r=>r.split(c).some(s=>field(s.replaceAll('"',''))==='part') && r.includes(c)));
  return fromRows(delimited(text.replace(/^\uFEFF/,''),sep??',',26),file);
}

function fields<T extends Record<string,string>>(value:unknown,defaults:T):T {
  if(!value || typeof value!=='object' || Array.isArray(value)) throw Error('Expected an object of named fields.');
  const output:Record<string,string>={...defaults};
  for(const [k,v] of Object.entries(value)) {
    if(!Object.hasOwn(defaults,k) || !['number','string'].includes(typeof v)) throw Error('Invalid RFQ field '+k);
    output[k]=String(v).trim();
  }
  return output as T;
}
// Import editable inputs only. Never trust a supplied price, plan or "verified" flag.
export function request(text:string,source:string):Batch {
  const value=JSON.parse(text);
  if(!Array.isArray(value?.lines)||!value.lines.length) throw Error('Provide a JSON object with a nonempty lines array.');
  const report=value.schema==='helios.rfq.v1';
  if(!report && Object.keys(value).some(k=>!['lines','rates','reference','policy'].includes(k))) throw Error('Expected lines, rates, reference and policy.');
  return {reference:String(value.reference??''),rates:fields(value.rates??{},sampleRates),
    policy:value.policy===undefined?undefined:fields(value.policy,defaultPolicy),
    items:value.lines.map((row:Record<string,unknown>,index:number):Item=>{
      const {breaks,...base}=row;
      if(breaks!==undefined && (!Array.isArray(breaks)||breaks.length>25)) throw Error('Use up to 25 quantity breaks per part.');
      const tiers=Array.isArray(breaks)?{breaks:breaks.map(t=>fields(t,emptyBreak))}:{};
      if(!report) return {...tiers,input:fields(base,emptyLine),source:source+' · '+(index+1)};
      const ev=row.evidence as Evidence|undefined;
      return {...tiers,input:fields(row.input,emptyLine),source:String(row.source??source),
        needsFixture:row.fixture || row.needsFixture ? true : undefined,
        document:row.document?String(row.document):undefined,issue:ev?.plan?.contour?'Reopen the contour job in CAM and quote again to restore mounted setup evidence.':row.issue?String(row.issue):undefined,
        evidence:ev?{file:String(ev.file),sha256:String(ev.sha256),restoreHolding:String(ev.restoreHolding??ev.plan?.holding??''),
          translation:ev.translation, error:'Reattach the original CAD file to recalculate CAM or supply manual costs.'}:undefined};
    })};
}

async function pdf(bytes:Uint8Array,name:string,{extractText,getDocumentProxy}:typeof import('unpdf')):Promise<Item> {
  const doc=await getDocumentProxy(bytes);
  try {
    if(doc.numPages>50) throw Error('Split the PDF into at most 50 pages.');
    const {text}=await extractText(doc,{mergePages:true});
    const quantity=[...text.matchAll(/\b(?:qty|quantity)\s*[:=]\s*(\d+)\b(?![.,]\d)/gi)];
    const materials=[...text.matchAll(/\bmaterial\s*[:=]\s*([^\n;|]{1,50})(?=[\n;|]|$)/gi)];
    return {source:name+' · check PDF',document:text.trim()||'No selectable text. Read the drawing and enter the requirements manually.',
      input:{...emptyLine,part:name.replace(/\.pdf$/i,''),quantity:quantity.length===1?quantity[0][1]:'',
        material:materials.length===1?materials[0][1].trim():''}};
  } finally { await doc.loadingTask.destroy(); }
}

export type Upload=Pick<File,'name'|'size'|'text'|'arrayBuffer'> & {exchange?:ExchangeFile};
export async function ingest(files:Upload[],worker:()=>Promise<Aetheris>,mode:Mode,progress:(s:string)=>void,
  prior:Item[]=[],loadPdf=()=>import('unpdf')) {
  const items:Item[]=[],steps:Upload[]=[];
  const reviews:ReturnType<typeof readFixture>[]=[];
  let config:Batch|undefined;
  for(const f of files) {
    progress('Reading '+f.name);
    try {
      if(providerOf(f.name)) { steps.push(f); continue; }
      if(f.size>(isStep(f.name)?64:10)*1024*1024) throw Error('Split this file into smaller inputs.');
      if(isStep(f.name)) steps.push(f);
      else if(/\.json$/i.test(f.name)) {
        const text=await f.text();
        if(JSON.parse(text)?.schema===reuseSchema) {
          reviews.push(readFixture(text));
          continue;
        }
        if(config) throw Error('Use one JSON request per batch.');
        config=request(text,f.name);
        items.push(...config.items);
      } else if(/\.xlsx$/i.test(f.name)) items.push(...fromRows(workbook(new Uint8Array(await f.arrayBuffer()),'rfq'),f.name));
      else if(/\.pdf$/i.test(f.name)) items.push(await pdf(new Uint8Array(await f.arrayBuffer()),f.name,await loadPdf()));
      else if(/\.(csv|tsv|txt)$/i.test(f.name)) items.push(...table(await f.text(),f.name));
      else throw Error('Use STEP, CSV, TSV, XLSX, PDF or JSON.');
    } catch(e) {
      items.push({source:f.name,input:{...emptyLine,part:f.name},issue:message(e)});
    }
  }
  if(items.length+steps.length+prior.length>1000) throw Error('Split this batch into fewer than 1,000 lines.');
  if(config && prior.length) throw Error('Open JSON in an empty batch to keep shop rates separate.');
  // Preserve edits. A newly attached STEP can also complete earlier pasted lines.
  items.unshift(...prior.map(item=>({...item})));
  for(const [index,f] of steps.entries()) {
    progress('Checking '+f.name+' · '+(index+1)+' of '+steps.length);
    const key=stem(f.name);
    const matches=items.filter(i=>stem(i.evidence?.file??i.input.part)===key);
    if(steps.filter(s=>stem(s.name)===key).length>1) {
      const issue='Duplicate CAD identifier. Rename each revision and retry.';
      for(const item of matches) item.issue ||= issue;
      items.push({source:f.name,input:{...emptyLine,part:f.name},issue});
      continue;
    }
    if(!matches.length) {
      const item={source:f.name,input:{...emptyLine,part:f.name}};
      items.push(item);matches.push(item);
    }
    try {
      // Restore each saved setup independently for batches mixing different workholding.
      const saved=matches[0].evidence;
      const holding=modes.find(m=>m===saved?.restoreHolding);
      const native=providerOf(f.name);
      const {translation,step,error}=f.exchange??{};
      if(native && (!step || translation?.provider!==native || error))
        throw Error(error??'Translate this file in Helios Desktop or attach a STEP.');
      const cad=step??f;
      const evidence=await plan(await worker(),cad.name,await cad.text(),holding??mode);
      evidence.file=f.name;
      if(translation) evidence.translation=translation;
      for(const item of matches) {
        if(item.evidence && (item.evidence.sha256!==evidence.sha256 ||
          item.evidence.translation && item.evidence.translation.sourceSha256!==translation?.sourceSha256))
          item.issue='CAD revision mismatch. Recheck requirements and start a new request.';
        else item.evidence=evidence;
      }
    } catch(e) {
      for(const item of matches) item.issue=message(e);
    }
  }
  for(const review of reviews) {
    const matches=items.filter(i=>!i.issue && i.evidence?.sha256===review.stepSha256 && (i.evidence.plan || i.evidence.shape));
    if(matches.length!==1) throw Error('Attach exactly one matching revised STEP with each fixture review. Check the revision and import diagnostics.');
    if(matches[0].fixture) throw Error('Duplicate fixture review. Remove the existing review before attaching a new one.');
    matches[0].fixture=review;
    delete matches[0].needsFixture;
  }
  return {items,config};
}
