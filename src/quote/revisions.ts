import { emptyBreak, emptyLine, partLabel, type Evidence, type Item, type Line } from './estimate';
import { request } from './intake';
import { newOffer, type Offer, type Report } from './quotation';

export type Draft = {offer:Offer; report:Report};
export type Revision = Draft & {savedAt:string; pdf:Blob; parent?:string};
export const label=(o:Offer)=>o.number+' / Rev '+o.revision;
const key=(o:Offer)=>[o.number,o.revision].map(s=>s.trim().toUpperCase());
const storeName='revisions';

// Store the original render and its inputs in one transaction. add() also
// protects against two tabs trying to issue the same revision concurrently.
export function historyStore(entry?:Revision):Promise<Revision[]> {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('helios-quotes',1);
    open.onupgradeneeded=()=>open.result.createObjectStore(storeName);
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const tx=db.transaction(storeName,entry?'readwrite':'readonly');
      const store=tx.objectStore(storeName);
      const list=entry?undefined:store.getAll();
      tx.oncomplete=()=>resolve((list?.result??[]).sort((a,b)=>b.savedAt.localeCompare(a.savedAt)));
      tx.onabort=()=>reject(Error(tx.error?.name==='ConstraintError'?
        'This number and revision already exist. Use a new revision.':'Could not access saved quotes. Check browser storage.'));
      if(entry) store.add(entry,key(entry.offer));
      db.close();
    };
  });
}

export function nextRevision(o:Offer,history:Revision[]) {
  const used=new Set(history.filter(r=>key(r.offer)[0]===key(o)[0]).map(r=>key(r.offer)[1]));
  let rev=o.revision.trim();
  do {
    if(/^[A-Y]$/i.test(rev)) rev=String.fromCharCode(rev.charCodeAt(0)+1);
    else if(/\d+$/.test(rev)) rev=rev.replace(/\d+$/,n=>String(BigInt(n)+1n).padStart(n.length,'0'));
    else rev+='-1';
  } while(used.has(rev.toUpperCase()));
  return rev;
}

export function repeat(entry:Revision,history:Revision[]) {
  // Re-admit inputs only. Stored CAM, cost and route results are historical evidence.
  const batch=request(JSON.stringify(entry.report),'Saved quote');
  batch.reference=entry.offer.reference;
  batch.items=batch.items.map((item,priorIndex)=>({...item,priorIndex,
    input:{...item.input,supplierRef:'',subcontractRef:''},
    breaks:item.breaks?.map(b=>({...b,supplierRef:'',subcontractRef:''}))
  }));
  const {issued,expires}=newOffer(entry.report);
  return {batch,draft:{report:entry.report,offer:{...entry.offer,firm:false,issued,expires,
    revision:nextRevision(entry.offer,history)}}};
}

function identity(item:Item) {
  return JSON.stringify([partLabel(item.input),item.input.material,item.evidence?.sha256]);
}
export function resume(report:Report,previous?:Draft) {
  const fresh=newOffer(report);
  if(!previous) return fresh;
  const {offer,report:old}=previous;
  const sameParts=report.lines.length===old.lines.length && report.lines.every((line,i)=>identity(line)===identity(old.lines[i]));
  fresh.prices.lines.forEach((line,i)=>{
    if(old.lines[i] && identity(report.lines[i])===identity(old.lines[i]))
      line.description=offer.prices.lines[i].description;
  });
  return {...offer,firm:false,prices:fresh.prices,scope:sameParts?offer.scope:'',
    reference:report.reference===old.reference?offer.reference:report.reference};
}

const cleared={supplierRef:'',subcontractRef:'',packUsd:'',subcontractUsd:''};
export function editInput(item:Item,field:keyof Line,value:string):Item {
  const spec=['part','material','drawingRev'].includes(field);
  const vendor=['supplierName','supplierPart','packSize'].includes(field);
  const reset=spec||vendor||field==='quantity';
  const input={...item.input,...(reset?cleared:{}),[field]:value};
  if((field==='drawingRev'||field==='part') && item.input[field].trim()) {
    input.blankUsd='';input.cycleMinutes='';input.setups='';input.extraUsd='0';
  }
  return {...item,input,breaks:spec||vendor?item.breaks?.map(b=>({...b,...cleared})):item.breaks};
}

export function replacePart(old:Item,evidence:Evidence):Item {
  if(!evidence.plan&&!evidence.shape) throw Error(evidence.geometryError||evidence.error||'Unable to verify this STEP.');
  if(old.evidence?.sha256===evidence.sha256 && !old.evidence.translation)
    return {...old,evidence,issue:old.issue?.startsWith('CAD revision mismatch')?undefined:old.issue};
  const i=old.input;
  return {priorIndex:old.priorIndex,source:'Revised STEP · '+evidence.file,evidence,
    input:{...emptyLine,part:evidence.file,quantity:i.quantity,material:i.material,route:i.route,
      supplierName:i.supplierName,supplierContact:i.supplierContact},
    breaks:old.breaks?.map(b=>({...emptyBreak,quantity:b.quantity})),
    needsFixture:!!(old.fixture||old.needsFixture||old.evidence?.plan?.contour)};
}
