import { useEffect, useRef, useState } from 'react';
import { Aetheris } from '@aetheris/cad';
import { emptyLine, estimate, price, reply, sampleRates, usd, type Batch, type Line } from './estimate';
import { ingest, modes, type Mode } from './intake';
import './quote.css';

const labels = {
  hourly:'Shop cost / h · $', setupMinutes:'Min / setup', handlingMinutes:'Extra min / pc',
  aluminumPerKg:'6061-T6 / kg · $', marginPercent:'Margin · %', minimumLot:'Min / lot · $',
};
const factors={
  steelPerKg:'Steel / kg · $',steelTimeFactor:'Steel time ×',roughCm3Min:'Rough cm³/min',
  flatMm2Min:'Flat mm²/min',roundMm2Min:'Round mm²/min',complexMm2Min:'Form mm²/min',
  turnMm2Min:'Turn mm²/min',threadMinutes:'Thread min/pc',indexSeconds:'Index s/tooth',bevelSeconds:'Bevel s/tooth',secondaryMinutes:'Secondary min/pc',buyMinutes:'Buy min/line',
  detailSeconds:'Detail s/patch',stockAllowanceMm:'Stock mm/side',
};
const driverLabels:Record<string,string>={
  turning:'Turn blank',secondary:'Secondary work',threading:'Thread allowance',toothCutting:'Tooth cutting',
  roughing:'Stock removal',facing:'Outer planes',inset:'Other planes',round:'Cylinders & cones',complex:'Form surfaces',detail:'Face detail',
};
const blank:Batch={reference:'',rates:sampleRates,items:[]};
function save(name:string,text:string) {
  const a=document.createElement('a');
  a.download=name;
  a.href=URL.createObjectURL(new Blob([text],{type:name.endsWith('.json')?'application/json':'text/plain'}));
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

export default function QuoteWorkspace({close}:{close:()=>void}) {
  const [batch,setBatch]=useState(blank);
  const [index,select]=useState(0);
  const [mode,setMode]=useState<Mode>(modes[0]);
  const [paste,setPaste]=useState<string|null>(null);
  const [busy,progress]=useState('');
  const [error,setError]=useState('');
  const [draft,setDraft]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const worker=useRef<Aetheris|null>(null);
  const report=estimate(batch);
  const count=batch.items.length;
  const line=report.lines[index], plan=line?.evidence?.plan;
  const shape=line?.evidence?.shape,range=line?.range;
  useEffect(()=>{
    const guard=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true};
    if(count || busy) window.addEventListener('beforeunload',guard);
    return ()=>window.removeEventListener('beforeunload',guard);
  },[count,busy]);
  async function add(files:File[]) {
    if(!files.length || busy)return;
    setError('');progress('Reading files…');
    try {
      const {items,config}=await ingest(files,async()=>worker.current??=await Aetheris.create({worker:true}),mode,progress,batch.items);
      setBatch({...(config??batch),items});
      select(Math.min(count,items.length-1));setPaste(null);
    } catch(e){setError(e instanceof Error?e.message:String(e))}
    finally {worker.current?.terminate();worker.current=null;progress('')}
  }
  const buying=line?.basis==='Buy';
  const make=buying?price({...line,input:{...line.input,route:'auto'}},batch.rates):undefined;
  function edit(key:keyof Line,value:string){
    const items=batch.items.slice();
    items[index]={...items[index],input:{...line.input,[key]:value}};
    setBatch({...batch,items});
  }
  const field=(key:keyof Line,label:string,hint='')=><label>{label}
    <input value={line.input[key]} placeholder={hint} onChange={e=>edit(key,e.target.value)}/></label>;
  function detachFixture(){
    const items=batch.items.slice();
    items[index]={...items[index],fixture:undefined,needsFixture:undefined,input:{...line.input,jawBlanksUsd:''}};
    setBatch({...batch,items});
  }
  const clear=()=>!count || confirm('Discard this batch? Save JSON first to keep your inputs.');
  return <main className="rfq" onDragOver={e=>e.preventDefault()} onDrop={e=>{
    e.preventDefault();if(!draft)void add(Array.from(e.dataTransfer.files));
  }}>
    <header><button disabled={!!busy} onClick={()=>{if(clear())close()}}>← Helios</button>
      <strong>Quotes</strong><input aria-label="Customer and RFQ reference" placeholder="Customer / RFQ reference" value={batch.reference} disabled={!!busy}
        onChange={e=>setBatch({...batch,reference:e.target.value})}/>
      <span className="rfq-grow"/><button disabled={!count||!!busy} onClick={()=>{if(clear()){setBatch(blank);select(0);setError('')}}}>Reset</button>
      <button disabled={!count||!!busy} onClick={()=>save('estimate.json',JSON.stringify(report,null,2))}>Save JSON</button>
      <button className="rfq-primary" disabled={report.totalCents===null||!!busy} onClick={()=>setDraft(true)}>Review reply ↗</button>
    </header>
    <fieldset disabled={!!busy}>
      <section className="rfq-tools">
        <div><div className="rfq-caps">Estimating / USD</div><h1>Batch estimate</h1></div>
        <span className="rfq-grow"/>
        <label>Setup for new STEP files<select value={mode} onChange={e=>setMode(e.target.value as Mode)}>{modes.map(m=><option key={m}>{m}</option>)}</select></label>
        <button onClick={()=>{setBatch({...batch,items:[...batch.items,{input:emptyLine,source:'Manual'}]});select(count)}}>+ Line</button>
        <button onClick={()=>setPaste(paste===null?'':null)}>Paste rows</button>
        <input type="file" ref={input} hidden multiple accept=".step,.stp,.xlsx,.csv,.tsv,.txt,.pdf,.json"
          onChange={e=>{void add(Array.from(e.target.files??[]));e.target.value=''}}/>
        <button className="rfq-primary" onClick={()=>input.current?.click()}>Add files…</button>
      </section>
      {paste!==null && <div className="rfq-paste"><textarea aria-label="RFQ rows" rows={4} placeholder={'Part,Qty,Material,BlankUsd,CycleMinutes,Setups,ExtraUsd\nPlate-A,25,6061-T6,,,,50'} value={paste} onChange={e=>setPaste(e.target.value)}/>
        <button disabled={!paste.trim()} onClick={()=>void add([new File([paste],paste.trim().startsWith('{')?'paste.json':'paste.tsv')])}>Import rows</button></div>}
      {busy && <p role="status">{busy}</p>}
      {error && <p className="rfq-error" role="alert">{error}</p>}
      <div className="rfq-rate">
        <div><strong>Shop rates</strong><small>Check example defaults</small></div>
        {(Object.keys(labels) as (keyof typeof labels)[]).map(k=><label key={k}>{labels[k]}
          <input inputMode="decimal" value={batch.rates[k]} onChange={e=>setBatch({...batch,rates:{...batch.rates,[k]:e.target.value}})}/></label>)}
      </div>
      <details className="rfq-factors"><summary>Process rates · example machining and sourcing assumptions</summary>
        <div className="rfq-fields">{(Object.keys(factors) as (keyof typeof factors)[]).map(k=><label key={k}>{factors[k]}
          <input inputMode="decimal" value={batch.rates[k]} onChange={e=>setBatch({...batch,rates:{...batch.rates,[k]:e.target.value}})}/></label>)}</div>
        <p>When CAM cannot plan a closed solid, Helios checks for round stock, turning, teeth and thread allowances before estimating general milling. The bands vary stock, setup count and run time. These scenarios have no statistical coverage guarantee. Check tolerances, access and specialist operations.</p>
      </details>
      <div className="rfq-grid"><div>
        {!count?<div className="rfq-drop">
          <div className="rfq-caps">Local files only</div><h2>Drop the RFQ here</h2>
          <p>Add STEP files together with a parts list. Match the Part column to each STEP filename. Include Qty and Material where available.</p>
          <p>CSV · Excel values · PDF text · Agent JSON</p>
          <button onClick={()=>setPaste('Part,Qty,Material,BlankUsd,CycleMinutes,Setups,ExtraUsd\nMount,25,6061-T6,8,12,1,30\nShaft,10,Steel,15,22,2,0')}>Try sample rows</button>
        </div>:<>
          <div className="rfq-summary"><div><strong>{report.priced} / {count} priced</strong>
            <small>{report.totalCents===null?'Partial subtotal · resolve missing lines':'Estimated total · before tax and freight'}</small></div>
            {report.totalRange?<div><b>{usd(report.totalRange.low)} – {usd(report.totalRange.high)}</b><small>Planning range · base {usd(report.totalCents!)}</small></div>:
              <b>{report.subtotalCents===null?'Out of range':usd(report.subtotalCents)}</b>}</div>
          <div className="rfq-list"><div className="rfq-row rfq-caps"><span>Part</span><span>Qty</span><span>Basis</span><span>Unit</span><span>Lot</span></div>
            {report.lines.map((l,j)=><button key={j} className="rfq-row" aria-pressed={index===j} onClick={()=>select(j)}>
              <span>{l.input.part||'Untitled'}<small>{l.input.material||(l.basis==='Buy'?'As supplied':'6061-T6')}{l.assumptions.length?' *':''}</small>
                {l.fixture && l.basis!=='Buy' && <small>Jaws · {l.fixture.decision}{l.jaws && l.jaws.saved>0?' · save '+usd(Math.round(l.jaws.saved*100))+' / lot':''}</small>}</span>
              <span>{l.input.quantity||'1'}</span><span className={!l.amount?'rfq-error':''}>{l.amount?l.basis:'Review'}{l.process.purchaseCandidate&&l.basis!=='Buy'&&<small>Check buy</small>}</span>
              <span>{l.amount?usd(l.amount.unitCents):'—'}</span><b>{l.amount?usd(l.amount.lotCents):'—'}
                {l.range && <small>{usd(l.range.low.lotCents)} – {usd(l.range.high.lotCents)}</small>}</b></button>)}
          </div>
          <p>* Assumed values. Each row is a separate lot. Run alternative quantities in separate batches.</p>
        </>}
        <details><summary>Pricing and import rules</summary>
          <p>Production shop CAM checks supported plates. One setup assumes a finished underside. Feed time excludes rapids, tool changes and loading. Allow for these in extra minutes. Review drawings, jaws, programming, inspection, scrap and finishing. Add any uncovered cost to Extra / lot.</p>
          <p>Stock uses a rectangular blank at 2.7 g/cm³ for 6061-T6. Geometry estimates also support plain carbon steel at 7.85 g/cm³. Other materials need manual costs and time. Divide lot cost by one minus margin, apply the minimum, then round unit price up to cents.</p>
          <p>Use one values-only Excel sheet or paste Part, Qty, Material, BlankUsd, CycleMinutes, Setups, ExtraUsd, Notes. PDF text is a single review line per file. Check labels and split multiple parts manually. Attach original STEP files when opening saved JSON. The JSON includes internal costs and extracted notes.</p>
        </details>
      </div>
      <aside>{line?<><div className="rfq-summary"><strong>Line {index+1}</strong>
        <button onClick={()=>{setBatch({...batch,items:batch.items.filter((_,j)=>j!==index)});select(Math.max(0,index-1))}}>Remove</button></div>
        <p>{line.source}</p>
        {line.document && <details open><summary>Check extracted text</summary><pre>{line.document}</pre></details>}
        {!line.issue && <div className="rfq-plan">
          <label>Quote route<select value={line.input.route.toLowerCase()} onChange={e=>edit('route',e.target.value)}>
            <option value="auto">Make · automatic</option><option value="mill">Make · rectangular stock</option>
            <option value="buy">Buy · supplier pack</option></select></label>
          {line.process.notes.map(note=><small key={note}>{note}</small>)}
          {(make??line).buyThreshold!==undefined && <p>Buy below {usd(Math.floor((make??line).buyThreshold!*100))} for all packs to beat the base make cost, including procurement time.</p>}
          {buying && <>
            <div className="rfq-fields">{field('packUsd','Pack price · $')}{field('packSize','Pieces / pack')}</div>
            {field('supplierRef','Supplier quote reference')}
            <small>Whole packs plus procurement time, extras and margin. No machining minimum.</small>
            {line.amount && <strong>Order {line.amount.packs} pack(s) · {usd(line.amount.lotCents)} sell price</strong>}
            {make?.amount && <p>Make comparison · {make.range?usd(make.range.low.lotCents)+' – '+usd(make.range.high.lotCents):usd(make.amount.lotCents)}</p>}
          </>}
        </div>}
        {!buying && !line.issue && (line.fixture || line.needsFixture || line.input.jawBlanksUsd ? <section className="rfq-plan">
          <div className="rfq-summary"><strong>Jaws · {line.fixture?.decision??'Review required'}</strong>
            <button onClick={detachFixture}>Remove review</button></div>
          {line.fixture && <>
            <small>{line.fixture.profile} · {line.fixture.mount} · imported shop review</small>
            <p>{line.fixture.reason}</p>
            {line.fixture.outstanding.map(note=><small key={note}>{note}</small>)}
            {field('jawBlanksUsd','New blank pair · $','Shop cost for both blanks')}
            <small>New pair feed {line.fixture.newFeedMinutes.toFixed(2)} min{line.fixture.decision==='Recut'?' · full pass on both jaws':''}. Count setup and inspection separately. Exclude jaws from Extra.</small>
            {line.jaws && <>
              <div className="rfq-cost"><span>New pair with machining</span>{usd(Math.round(100*line.jaws.replacement))}</div>
              <div className="rfq-cost"><span>Jaw cost this lot</span>{usd(Math.round(100*line.jaws.selected))}</div>
              <strong>{usd(Math.round(100*line.jaws.saved))} saved before margin</strong>
            </>}
          </>}
        </section> : line.evidence && <small>Reusing jaws? Add the shop’s reuse.json with the revised STEP.</small>)}
        {!buying && line.evidence?.error && <details><summary>CAM unavailable · review reason</summary><p>{line.evidence.error}</p></details>}
        {!buying && line.evidence?.geometryError && <p className="rfq-error">Geometry unavailable · {line.evidence.geometryError}</p>}
        {!buying && shape && <div className="rfq-plan">
          {range && <><strong>{usd(range.low.lotCents)} – {usd(range.high.lotCents)} / lot</strong>
            <div>{range.confidence} confidence · unverified machining scenario</div>
            <small>{range.low.minutes.toFixed(1)}–{range.high.minutes.toFixed(1)} min / piece · {range.low.setups}–{range.high.setups} setups</small></>}
          <small>Part {shape.boundsMm.map(x=>+x.toFixed(2)).join(' × ')} mm · {shape.faces} faces</small>
          {range && <details open><summary>Cost drivers · base lot</summary>
            <small>Blank {range.stockMm.length===2?'Ø':''}{range.stockMm.map(x=>+x.toFixed(2)).join(' × ')} mm · {range.removedCm3.toFixed(1)} cm³ removed / piece</small>
            {range.drivers.map(d=><div className="rfq-cost" key={d.name}><span>{driverLabels[d.name]}</span><small>{d.minutes.toFixed(2)} min/pc</small><span>{usd(Math.round(d.lotUsd*100))}</span></div>)}
            {range.risks.map(risk=><small key={risk}>{risk}</small>)}
          </details>}
        </div>}
        {!buying && plan && <div className="rfq-plan"><strong>{line.evidence?.file} · {plan.holding}</strong>
          <div>{plan.stockMm.join(' × ')} mm · {plan.feedMinutes.toFixed(2)} min feed</div>
          <small>{plan.tools.join(' / ')}</small></div>}
        {line.issue?<p className="rfq-error">{line.issue} Remove this row and retry.</p>:<>
          <div className="rfq-fields">{line.evidence?<label>Part<input readOnly value={line.input.part} title="Bound to the original STEP"/></label>:field('part','Part')}{field('quantity','Quantity','1')}{field('material','Material',buying?'As supplied':'6061-T6')}
            {!buying && <>
            {field('setups','Setups',String(line.amount?.setups??plan?.setups??1))}
            {field('blankUsd','Blank / pc · $',line.amount?.blankKg?'Auto · '+(line.amount.costUsd.stock!/line.amount.quantity).toFixed(2):'Required')}
            {field('cycleMinutes','Run min / pc',line.basis==='CAM feed'?'Feed · '+plan?.feedMinutes.toFixed(2):range?'Est. · '+line.amount?.minutes.toFixed(2):'Required')}
            </>}
            {field('extraUsd','Extra / lot · $')}{field('notes','Internal notes')}</div>
          {line.assumptions.length>0 && <p>Assuming {line.assumptions.join(' · ')}</p>}
          {line.problems.length>0 && <p className="rfq-error">{line.problems.join(' ')}</p>}
          {line.amount && <><h3>Lot cost</h3>{Object.entries(line.amount.costUsd).map(([k,v])=><div key={k} className="rfq-cost"><span>{k}</span><span>{usd(Math.round(v*100))}</span></div>)}
            <div className="rfq-summary"><strong>Estimated sale</strong><strong>{usd(line.amount.lotCents)}</strong></div></>}
        </>}</>:<><h2>From file to price</h2><p>1. Choose a setup and add parts.</p><p>2. Check the material, quantities and shop rates. Fill in manual costs for unsupported geometry.</p><p>3. Save the calculation for your team or review a customer reply without internal rates.</p></>}</aside>
      </div>
    </fieldset>
    {draft && <dialog ref={d=>{if(d&&!d.open)d.showModal()}} onCancel={()=>setDraft(false)}>
      <h2>Review budgetary estimate</h2><p>Confirm rates, quantities and scope before sharing. Nothing is sent automatically.</p>
      {report.totalRange && <p className="rfq-error">Includes rough machining scenarios. Confirm feasibility and special operations with the shop.</p>}
      <pre>{reply(report)}</pre>
      <button onClick={()=>setDraft(false)}>Back</button> <button className="rfq-primary" onClick={()=>save('estimate.txt',reply(report))}>Download reply</button>
    </dialog>}
  </main>;
}
