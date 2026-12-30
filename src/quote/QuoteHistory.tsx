import { useEffect, useState } from 'react';
import { historyStore, label, type Revision } from './revisions';

export function QuoteHistory({close,revise}:{close:()=>void;revise:(v:Revision,history:Revision[])=>void}) {
  const [history,setHistory]=useState<Revision[]>([]);
  const [error,fail]=useState('');
  const [query,search]=useState('');
  useEffect(()=>{void historyStore().then(setHistory).catch(e=>fail(e.message));},[]);
  function download(entry:Revision){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(entry.pdf);
    a.download=label(entry.offer).replace(/[^\w.-]+/g,'-')+'.pdf';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  const matches=history.filter(({offer:o})=>[label(o),o.customer,o.reference,...o.prices.lines.map(l=>l.description)]
    .join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <dialog aria-label="Saved quotes" ref={el=>{if(el&&!el.open)el.showModal()}} onCancel={close} className="rfq-history">
    <div className="rfq-summary"><h2>Saved quotes</h2><button onClick={close}>Close</button></div>
    <p>Private to this browser. New revision keeps the original PDF and starts a fresh estimate. Reattach CAD and confirm supplier offers.</p>
    <input type="search" aria-label="Find saved quotes" placeholder="Quote, customer, RFQ or part" value={query} onChange={e=>search(e.target.value)}/>
    {error?<p role="alert">{error}</p>:!matches.length && <p>{query?'No matching quotes.':'Save a revision in the quotation editor to keep it here.'}</p>}
    {matches.map(entry=>{
      const o=entry.offer;
      return <section key={JSON.stringify([o.number,o.revision])}>
        <div className="rfq-summary"><strong>{label(o)}</strong><span>{o.firm?'Firm':'Budgetary'} · {o.issued}</span></div>
        <p>{o.customer} · {o.reference} {entry.parent && ' · From '+entry.parent}</p>
        {o.prices.lines.map((l,i)=><div key={i}>{l.description} · {[l,...l.alternatives??[]].map(v=>v.qty+' × '+v.unit).join('  /  ')}</div>)}
        <div className="rfq-summary"><button onClick={()=>download(entry)}>Original PDF</button>
          <button className="rfq-primary" onClick={()=>revise(entry,history)}>New revision</button></div>
      </section>;
    })}
  </dialog>;
}
