import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { historyStore, resume, type Draft } from './revisions';
import { issue, storageKey, type Offer, type Report } from './quotation';
import './offer.css';

export function QuotationDialog({report,previous,parent,close}:{
  report:Report; previous?:Draft; parent?:string; close:(state:Draft)=>void
}) {
  const [o,change]=useState(()=>resume(report,previous));
  const [saved,setSaved]=useState<Offer>();
  const [saving,setSaving]=useState(false);
  const [storageError,setStorageError]=useState('');
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [ready,setReady]=useState<{offer:Offer;url:string;pdf:Blob}>();
  const url=ready?.offer===o ? ready.url : '';
  const problem=issue(o);
  useEffect(()=>{
    let cancelled=false, blob='';
    setError('');setStorageError('');
    const timer=setTimeout(async()=>{
      try {
        const {quotationPdf}=await import('./quotationPdf');
        const bytes=await quotationPdf(o,!!problem);
        if(!cancelled) {
          const pdf=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
          blob=URL.createObjectURL(pdf);
          setReady({offer:o,url:blob,pdf});
        }
      } catch(e) { if(!cancelled) setError(e instanceof Error?e.message:'Could not prepare the PDF.'); }
    },300);
    return ()=>{cancelled=true;clearTimeout(timer);if(blob) URL.revokeObjectURL(blob);};
  },[o,problem]);
  const update=(patch:Partial<Offer>)=>change({...o, firm:false, ...patch});
  function field(k:'number'|'revision'|'customer'|'attention'|'reference'|'scope'|'issued'|'expires',label:string) {
    const props={value:o[k],onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>update({[k]:e.target.value})};
    return <label>{label}{k==='scope'?<textarea rows={4} {...props}/>:<input type={k==='issued'||k==='expires'?'date':'text'} {...props}/>}</label>;
  }
  function shop(key:keyof Offer['shop'], label:string, multi=false) {
    const props={value:o.shop[key], onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
      setNotice('');update({shop:{...o.shop,[key]:e.target.value}});
    }};
    return <label>{label}{multi?<textarea rows={2} {...props}/>:<input {...props}/>}</label>;
  }
  function save() {
    try {localStorage.setItem(storageKey,JSON.stringify(o.shop));setNotice('Saved on this browser.');}
    catch {setNotice('Browser storage unavailable. You can still export.');}
  }
  function download() {
    const a=document.createElement('a');
    a.href=url;
    a.download=((o.firm?'Quote-':'Estimate-')+o.number+'-Rev'+o.revision).replace(/[^\w.-]+/g,'-')+'.pdf';
    a.click();
  }
  async function archive(){
    if(!ready || !url || problem || saving) return;
    setSaving(true);
    try {
      await historyStore({offer:o,report,parent,pdf:ready.pdf,savedAt:new Date().toISOString()});
      setSaved(o);
    } catch(e) { setStorageError(e instanceof Error?e.message:'Could not save this revision.'); }
    finally {setSaving(false);}
  }
  const exit=()=>{if(!saving)close({offer:o,report});};
  return createPortal(<dialog aria-label="Customer quotation" className="offer" ref={d=>{if(d&&!d.open)d.showModal()}}
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();exit();}}>
    <header><button onClick={exit}>← Estimate</button><strong>Customer quotation</strong>
      <select aria-label="Paper" value={o.shop.paper} onChange={e=>change({...o,shop:{...o.shop,paper:e.target.value}})}>
        <option>Letter</option><option>A4</option></select>
      <button title="Keep the internal estimate and exact PDF in this browser" disabled={!url||!!problem||saving||saved===o} onClick={archive}>
        {saved===o?'Revision saved':saving?'Saving…':'Save revision'}</button>
      <button disabled={!url||!!problem} onClick={download}>Download PDF</button></header>
    <div className="offer-fields">
      <h3>Quotation details</h3>
      <p>{parent && 'Based on '+parent+'. '}Save revision keeps a copy in this browser. Download PDF saves the customer document separately.</p>
      <div>{field('number','Quote number')}{field('revision','Revision')}</div>
      <div>{field('issued','Issued')}{field('expires','Valid through')}</div>
      {field('customer','Customer')}{field('attention','Attention / address (optional)')}{field('reference','RFQ reference (optional)')}
      <h3>Shop</h3>
      {shop('shop','Shop name')}{shop('contact','Email / phone')}{shop('address','Shop address (optional)',true)}
      <h3>Customer line items</h3>
      <p>Check descriptions and drawing revisions. Prices exclude taxes and freight. Change prices in the estimate.</p>
      {o.prices.lines.map((l,i)=><label key={i}>Part {i+1} · {[l,...(l.alternatives??[])].map(a=>a.qty).join(' / ')} × {l.material} · {l.alternatives?'lot options':l.amount}
        <input value={l.description} onChange={e=>update({prices:{...o.prices,lines:o.prices.lines.map((row,j)=>j===i?
          {...row,description:e.target.value}:row)}})}/></label>)}
      {field('scope','Scope and exclusions')}
      <h3>Terms</h3>
      {shop('lead','Lead time')}{shop('payment','Payment')}{shop('delivery','Delivery')}{shop('ordering','How to order',true)}
      <button onClick={save}>Save shop defaults</button>
      <p>{notice||'Saves shop, terms and paper on this browser only.'}</p>
    </div>
    <div className="offer-paper">{url ? <iframe title="PDF preview" src={url+'#toolbar=0&view=Fit'}/> :
      <span>{error||'Preparing preview…'}</span>}</div>
    <footer>{o.prices.range ? 'Budgetary only · Replace geometry estimates with confirmed prices for a firm quote.' :
      <label><input type="checkbox" checked={o.firm} onChange={e=>update({firm:e.target.checked})}/>
        Issue a firm quotation. I reviewed prices, assumptions, revisions and terms.</label>}
      <strong role="status">{storageError||error||problem||(saved===o?'Saved in this browser':o.firm?'Quotation':'Budgetary estimate')+' · '+o.prices.total}</strong>
    </footer>
  </dialog>,document.body);
}
