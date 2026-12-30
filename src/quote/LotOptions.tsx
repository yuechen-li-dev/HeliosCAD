import { emptyBreak, usd, type QuantityBreak } from './estimate';
import type {Report} from './quotation';

type Row=Report['lines'][number];
export function LotOptions({line,prior,update}:{line:Row;prior?:Row;update:(lots:QuantityBreak[])=>void}) {
  const lots=line.breaks??[];
  const route=line.input.route.toLowerCase();
  const purchasing=['compare','buy'].includes(route);
  const sub=['compare','subcontract'].includes(route);
  function edit(index:number,key:keyof QuantityBreak,value:string) {
    update(lots.map((b,i)=>index!==i?b:{...(key==='quantity'?emptyBreak:b),[key]:value}));
  }
  function input(i:number,key:keyof QuantityBreak,label:string) {
    return <label>{label}<input value={lots[i][key]} aria-label={label+' '+(i+1)}
      onChange={e=>edit(i,key,e.target.value)}/></label>;
  }
  const previous=prior?[prior,...prior.options]:[];
  function amount(lot:Row['options'][number],key:'unitCents'|'lotCents') {
    return lot.range?usd(lot.range.low[key])+' – '+usd(lot.range.high[key]):lot.amount?usd(lot.amount[key]):'—';
  }
  return <section className="rfq-breaks">
    <div className="rfq-summary"><h3>Quantity breaks</h3>
      <button disabled={lots.length>=25} onClick={()=>update([...lots,{...emptyBreak}])}>+ Quantity</button></div>
    <p>Choose one lot for {line.input.part}. Each includes its own setup, handling and applicable minimum.</p>
    {prior && <div className="rfq-previous">Previous · {prior.input.part} · {previous.map(a=>a.amount?.quantity+' × '+amount(a,'unitCents')).join(' / ')}
      <small>{prior.evidence && (line.evidence?.sha256!==prior.evidence.sha256?'CAD changed · review the new plan and scope':line.evidence?.plan||line.evidence?.shape?'Same CAD file':'Reattach the STEP to refresh the plan')}</small>
    </div>}
    <table><thead><tr><th>Qty</th><th>Basis</th><th>Unit</th><th>Lot</th>{prior && <th>Unit change</th>}<th/></tr></thead>
      <tbody>{[line,...line.options].map((lot,j)=>{
        const old=previous.find(a=>a.amount && a.amount.quantity===lot.amount?.quantity);
        const delta=lot.amount && old?.amount && !lot.range && !old.range ? lot.amount.unitCents-old.amount.unitCents : undefined;
        return <tr key={j}><td>{j?input(j-1,'quantity','Break quantity'):line.input.quantity||1}</td>
          <td>{lot.basis}{lot.amount?.packs && <small>{lot.amount.packs} packs</small>}</td>
          <td>{amount(lot,'unitCents')}</td><td>{amount(lot,'lotCents')}</td>
          {prior && <td>{delta===undefined?'—':(delta>0?'+':'')+usd(delta)}</td>}
          <td>{j>0 && <button aria-label={'Remove break '+j} onClick={()=>update(lots.filter((_,i)=>i!==j-1))}>×</button>}</td></tr>;
      })}</tbody>
    </table>
    {line.options.map((lot,i)=><div key={i}>
      {(purchasing||sub) && <strong>Break {i+1} · {lots[i].quantity||'—'} pieces</strong>}
      {(purchasing||sub) && <div className="rfq-fields">
        {purchasing && <>{input(i,'packUsd','Pack price · $')}{input(i,'supplierRef','Supplier reference')}</>}
        {sub && <>{input(i,'subcontractUsd','Lot cost · $')}{input(i,'subcontractRef','Subcontract reference')}</>}
      </div>}
      {lot.decision && <details><summary>Break {i+1} · route comparison</summary>
        {lot.decision.candidates.map(c=><div key={c.id}><strong>{c.id}</strong>
          {c.rules.map(r=><small key={r.id}>{r.result.evidence}</small>)}</div>)}</details>}
      {lot.problems.length>0 && <p className="rfq-error">Break {i+1} · {lot.problems.join(' ')}</p>}
    </div>)}
  </section>;
}
