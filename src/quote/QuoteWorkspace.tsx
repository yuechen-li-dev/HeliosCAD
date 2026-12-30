import { editInput, label, repeat, replacePart, type Draft, type Revision } from './revisions';
import { QuoteHistory } from './QuoteHistory';
import { LotOptions } from './LotOptions';
import { QuotationDialog } from './QuotationDialog';
import { useEffect, useRef, useState } from 'react';
import { Aetheris, type QuoteDecision } from '@aetheris/cad';
import { comparing, defaultPolicy, emptyLine, judge, estimate, price, reply, sampleRates, usd, type Batch, type Line } from './estimate';
import { ingest, plan as planStep, modes, type Mode } from './intake';
import { useExchange } from '../desktop/useExchange';
import { providerOf, translators } from '../desktop/exchange';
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
const examples=['Economy','Busy','Rush','Planning','Restricted'];
const blank:Batch={reference:'',rates:sampleRates,items:[]};
function save(name:string,text:string) {
  const a=document.createElement('a');
  a.download=name;
  a.href=URL.createObjectURL(new Blob([text],{type:name.endsWith('.json')?'application/json':'text/plain'}));
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function Decision({result}:{result:QuoteDecision}) {
  const winner=result.winner?.id;
  const chosen=result.candidates.find(c=>c.id===winner);
  const runner=result.candidates.find(c=>c.id===result.runnerUp);
  const difference=chosen&&runner?runner.scores[0].result.rawValue-chosen.scores[0].result.rawValue:0;
  function delta(rule:string) {
    const value=(c:typeof chosen)=>c?.rules.find(r=>r.id===rule)?.result.measured??0;
    return value(chosen)-value(runner);
  }
  const cents=Math.round(100*delta('lot')),days=delta('delivery');
  const ordered=[...result.candidates].sort((a,b)=>Number(b.id===winner)-Number(a.id===winner)||
    Number(b.id===result.runnerUp)-Number(a.id===result.runnerUp));
  return <section className="rfq-decision" aria-label="Sourcing decision">
    <strong>{winner?'Recommend '+winner:'No eligible route'}</strong>
    <small>{result.policyVersion} · {result.tieBroken?'Equal scores, selected by name':
      runner?usd(Math.round(difference*100))+' lower evaluated cost than '+runner.id:
        winner?'Only eligible route':'Check the offers and shop limits'}</small>
    {runner && <p>Compared with {runner.id}, {winner} costs {cents===0?'the same':usd(Math.abs(cents))+(cents>0?' more':' less')}
      {' '}and arrives {days===0?'at the same time':Math.abs(days)+(Math.abs(days)===1?' day':' days')+(days>0?' later':' sooner')}.</p>}
    {ordered.map(c=>{
      const cost=c.rules.find(r=>r.id==='lot')?.result;
      const score=c.scores[0]?.result;
      return <div key={c.id} className="rfq-choice" data-winner={winner===c.id}>
        <div className="rfq-summary"><strong>{c.id}{!c.admissible?' · ineligible':''}</strong><span>{cost?.passed?usd(Math.round(cost.measured*100))+' direct':''}</span></div>
        {score && <small>{score.evidence} <b>{usd(Math.round(score.rawValue*100))} evaluated</b></small>}
        {c.rules.filter(r=>!r.result.passed || (c.id==='Make' && (r.id==='shop'||r.id==='lot')))
          .map(r=><small className={r.result.passed?'':'rfq-error'} key={r.id}>{r.result.evidence}</small>)}
      </div>;
    })}
    <small>Lowest eligible evaluated cost wins. Time preference is excluded from the sale price.</small>
  </section>;
}

export default function QuoteWorkspace({close,initial}:{close:()=>void;initial?:Batch}) {
  const [batch,setBatch]=useState(initial??blank);
  const [index,select]=useState(0);
  const [mode,setMode]=useState<Mode>(modes[0]);
  const [paste,setPaste]=useState<string|null>(null);
  const [busy,progress]=useState('');
  const [error,setError]=useState('');
  const [draft,setDraft]=useState(false);
  const [pdf,setPdf]=useState(false);
  const [documentDraft,setDocumentDraft]=useState<Draft>();
  const [history,setHistory]=useState(false);
  const [parent,setParent]=useState<Revision>();
  const fileReplacement=useRef<HTMLInputElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const exchange=useExchange();
  const worker=useRef<Aetheris|null>(null);
  const [review,setReview]=useState<Awaited<ReturnType<typeof judge>>>();
  const policy=batch.policy??defaultPolicy;
  const report=estimate(batch,review);
  async function compareRoutes() {
    setError('');progress('Comparing routes…');
    try {
      worker.current=await Aetheris.create({worker:true});
      setReview(await judge(batch,worker.current));
    } catch(e){setReview(undefined);setError(e instanceof Error?e.message:String(e))}
    finally {worker.current?.terminate();worker.current=null;progress('')}
  }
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
      const converted=await exchange.batch(files);
      const uploads=files.map((file,i)=>providerOf(file.name)?{
        name:file.name,size:file.size,text:()=>file.text(),arrayBuffer:()=>file.arrayBuffer(),exchange:converted[i],
      }:file);
      const {items,config}=await ingest(uploads,async()=>worker.current??=await Aetheris.create({worker:true}),mode,progress,batch.items);
      setBatch({...(config??batch),items});
      select(Math.min(count,items.length-1));setPaste(null);
    } catch(e){setError(e instanceof Error?e.message:String(e))}
    finally {worker.current?.terminate();worker.current=null;progress('')}
  }
  const compare=line&&comparing(line);
  const buying=line?.basis==='Buy',sub=line?.basis==='Subcontract';
  const making=!buying&&!sub;
  const make=buying&&!compare?price({...line,input:{...line.input,route:'auto'}},batch.rates):undefined;
  function replaceLine(next:Batch['items'][number]) {
    setBatch({...batch,items:batch.items.map((item,i)=>i===index?next:item)});
  }
  function edit(key:keyof Line,value:string){
    replaceLine(editInput(batch.items[index],key,value));
  }
  async function replace(file?:File){
    if(!file || !line || busy) return;
    if(!/\.(stp|step)$/i.test(file.name) || file.size>64*1024*1024){
      setError('Choose one STEP part up to 64 MiB.');return;
    }
    progress('Checking '+file.name);setError('');
    try {
      worker.current=await Aetheris.create({worker:true});
      const evidence=await planStep(worker.current,file.name,await file.text(),mode);
      const next=replacePart(batch.items[index],evidence);
      if(line.evidence?.sha256!==evidence.sha256 && !confirm('Replace '+line.input.part+' with '+file.name+'? Quantities and material stay. Recheck the drawing revision, scope, supplier pricing and extra costs.'))return;
      replaceLine(next);
    } catch(e){setError(e instanceof Error?e.message:String(e))}
    finally {worker.current?.terminate();worker.current=null;progress('')}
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
    e.preventDefault();if(!draft && !pdf && !history)void add(Array.from(e.dataTransfer.files));
  }}>
    <header><button disabled={!!busy} onClick={()=>{if(clear())close()}}>{initial?'← CAM':'← Helios'}</button>
      <strong>Quotes</strong><input aria-label="Customer and RFQ reference" placeholder="Customer / RFQ reference" value={batch.reference} disabled={!!busy}
        onChange={e=>setBatch({...batch,reference:e.target.value})}/>
      <span className="rfq-grow"/><button disabled={!count||!!busy} onClick={()=>{if(clear()){setBatch(blank);setParent(undefined);setDocumentDraft(undefined);setReview(undefined);select(0);setError('')}}}>Reset</button>
      <button disabled={!count||!!busy} onClick={()=>save('estimate.json',JSON.stringify(report,null,2))}>Save JSON</button>
      <button disabled={report.totalCents===null||!!busy} onClick={()=>setDraft(true)}>Review reply ↗</button>
      <button className="rfq-primary" disabled={report.totalCents===null||!!busy} onClick={()=>setPdf(true)}>Quotation PDF</button>
      <button disabled={!!busy} onClick={()=>setHistory(true)}>Saved quotes</button>
      {pdf && <QuotationDialog report={report} previous={documentDraft} parent={parent && label(parent.offer)}
        close={state=>{setDocumentDraft(state);setPdf(false)}}/>}
      {history && <QuoteHistory close={()=>setHistory(false)} revise={(entry,list)=>{
        if(!clear())return;
        const restored=repeat(entry,list);
        setBatch(restored.batch);setDocumentDraft(restored.draft);setParent(entry);
        setHistory(false);setReview(undefined);setError('');setPaste(null);select(0);
      }}/> }
    </header>
    {exchange.dialog}
    <fieldset disabled={!!busy}>
      <section className="rfq-tools">
        <div><div className="rfq-caps">Estimating / USD</div><h1>Batch estimate</h1></div>
        <span className="rfq-grow"/>
        <label>{exchange.formats?'Setup for new CAD files':'Setup for new STEP files'}<select value={mode} onChange={e=>setMode(e.target.value as Mode)}>{modes.map(m=><option key={m}>{m}</option>)}</select></label>
        <button onClick={()=>{setBatch({...batch,items:[...batch.items,{input:emptyLine,source:'Manual'}]});select(count)}}>+ Line</button>
        <button onClick={()=>setPaste(paste===null?'':null)}>Paste rows</button>
        <input type="file" ref={input} hidden multiple accept={'.step,.stp,.xlsx,.csv,.tsv,.txt,.pdf,.json'+exchange.accept}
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
      {batch.items.some(comparing) && <section className="rfq-policy">
        <div className="rfq-summary">
          <label>Shop policy for comparisons
            <select value={examples.includes(policy.profile)?policy.profile:''}
              onChange={e=>setBatch({...batch,policy:{...policy,profile:e.target.value}})}>
              {examples.map(p=><option key={p}>{p}</option>)}
              <option value="">Custom instance…</option>
            </select>
          </label>
          {!examples.includes(policy.profile) &&
            <label>Instance name<input value={policy.profile} onChange={e=>setBatch({...batch,policy:{...policy,profile:e.target.value}})}/></label>}
          <div className="rfq-grow"><strong>Make, buy or subcontract</strong>
            <small>Compare complete lots independently. No capacity is reserved.</small></div>
          <button className="rfq-primary" onClick={compareRoutes}>Compare routes</button>
        </div>
        <details><summary>Edit Firmament policy</summary>
          <p>Choose Custom instance to use another name. Set dayValueUsd to the value of one day saved on a lot. Set maxMakeMinutes to your limit per lot.</p>
          <textarea aria-label="Firmament quote policy" rows={14} value={policy.library}
            onChange={e=>setBatch({...batch,policy:{...policy,library:e.target.value}})}/>
          <button onClick={()=>setBatch({...batch,policy:defaultPolicy})}>Restore examples</button>
        </details>
      </section>}
      {parent && <div className="rfq-plan">Revising {label(parent.offer)} · {parent.offer.customer}
        <small>Reattach unchanged STEP files with Add files. For changed geometry, select the line and choose Replace STEP. Confirm all external offers again.</small></div>}
      <div className="rfq-grid"><div>
        {!count?<div className="rfq-drop">
          <div className="rfq-caps">Local files only</div><h2>Drop the RFQ here</h2>
          <p>Add STEP{exchange.formats?' or '+exchange.formats:''} files together with a parts list. Match the Part column to each filename. Include Qty and Material where available.</p>
          {exchange.formats&&<p>Use one solid per native file. Have FreeCAD installed and the originating CAD app open. Fusion asks you to run one script per batch.</p>}
          <p>CSV · Excel values · PDF text · Agent JSON</p>
          <button onClick={()=>setPaste('Part,Qty,Material,BlankUsd,CycleMinutes,Setups,ExtraUsd\nMount,25,6061-T6,8,12,1,30\nShaft,10,Steel,15,22,2,0')}>Try sample rows</button>
        </div>:<>
          <div className="rfq-summary"><div><strong>{report.priced} / {count} priced</strong>
            <small>{report.totalCents===null?'Partial subtotal · resolve missing lines':report.hasBreaks?'First quantities only · excludes alternative lots':'Estimated total · before tax and freight'}</small></div>
            {report.totalRange?<div><b>{usd(report.totalRange.low)} – {usd(report.totalRange.high)}</b><small>Planning range · base {usd(report.totalCents!)}</small></div>:
              <b>{report.subtotalCents===null?'Out of range':usd(report.subtotalCents)}</b>}</div>
          <div className="rfq-list"><div className="rfq-row rfq-caps"><span>Part</span><span>Qty</span><span>Basis</span><span>Unit</span><span>Lot</span></div>
            {report.lines.map((l,j)=><button key={j} className="rfq-row" aria-pressed={index===j} onClick={()=>select(j)}>
              <span>{l.input.part||'Untitled'}{l.input.drawingRev && ' · Rev '+l.input.drawingRev}
                {!!l.options.length && <small>{l.options.length} alternative {l.options.length===1?'lot':'lots'}</small>}<small>{l.amount?.material||l.input.material||'—'}{l.assumptions.length?' *':''}</small>
                {l.fixture && !['Buy','Subcontract'].includes(l.basis) && <small>Jaws · {l.fixture.decision}{l.jaws && l.jaws.saved>0?' · save '+usd(Math.round(l.jaws.saved*100))+' / lot':''}</small>}</span>
              <span>{l.input.quantity||'1'}</span><span className={!l.amount?'rfq-error':''}>{l.amount?l.decision?.winner?.id??l.basis:'Review'}{!comparing(l)&&l.process.purchaseCandidate&&l.basis!=='Buy'&&<small>Check buy</small>}</span>
              <span>{l.amount?usd(l.amount.unitCents):'—'}</span><b>{l.amount?usd(l.amount.lotCents):'—'}
                {l.range && <small>{usd(l.range.low.lotCents)} – {usd(l.range.high.lotCents)}</small>}</b></button>)}
          </div>
          <p>* Assumed values. Select a row to compare alternative lot sizes.</p>
          {line && <LotOptions line={line} prior={line.priorIndex===undefined?undefined:parent?.report.lines[line.priorIndex]}
            update={breaks=>replaceLine({...batch.items[index],breaks})}/>}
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
        <div className="rfq-fields">
          {field('drawingRev','Drawing revision')}
          <button onClick={()=>fileReplacement.current?.click()}>Replace STEP</button>
          <input hidden ref={fileReplacement} type="file" accept=".step,.stp" onChange={e=>{void replace(e.target.files?.[0]);e.target.value=''}}/>
        </div>
        <details className="rfq-supplier" open={buying||sub||compare||!!line.input.supplierName}>
          <summary>Supplier · internal only</summary>
          {field('supplierName','Supplier name')}{field('supplierPart','Supplier part number')}{field('supplierContact','Supplier contact')}
          <small>Changing the supplier or SKU clears the previous offers for all quantities.</small>
        </details>
        {line.evidence?.translation&&<p>{line.evidence.file} · {translators[line.evidence.translation.provider]?.name} {line.evidence.translation.version} → AP242 · Geometry checked</p>}
        {line.document && <details open><summary>Check extracted text</summary><pre>{line.document}</pre></details>}
        {!line.issue && <div className="rfq-plan">
          <label>Quote route<select value={line.input.route.toLowerCase()} onChange={e=>edit('route',e.target.value)}>
            <option value="auto">Make · automatic</option><option value="mill">Make · rectangular stock</option>
            <option value="buy">Buy · supplier pack</option><option value="subcontract">Subcontract · complete lot</option>
            <option value="compare">Compare · shop policy</option></select></label>
          {compare && <>
            {line.decision && <Decision result={line.decision}/>}
            <p>Use the same revision, material and quantity for each offer. Enter whole days to delivery. Changes to part, material or quantity clear both references.</p>
            <div className="rfq-fields">{field('dueDays','Latest · days','Optional')}{field('makeDays','Make · days')}
              {field('buyDays','Buy · days')}{field('subcontractDays','Subcontract · days')}</div>
          </>}
          {line.process.notes.map(note=><small key={note}>{note}</small>)}
          {!compare && (make??line).buyThreshold!==undefined && <p>Buy below {usd(Math.floor((make??line).buyThreshold!*100))} for all packs to beat the base make cost, including procurement time.</p>}
          {(buying||compare) && <>
            <div className="rfq-fields">{field('packUsd','Pack price · $')}{field('packSize','Pieces / pack')}</div>
            {field('supplierRef','Supplier quote reference')}
            <small>Whole packs plus procurement time, extras and margin. No machining minimum.</small>
            {buying && line.amount && <strong>Order {line.amount.packs} pack(s) · {usd(line.amount.lotCents)} sell price</strong>}
            {make?.amount && <p>Make comparison · {make.range?usd(make.range.low.lotCents)+' – '+usd(make.range.high.lotCents):usd(make.amount.lotCents)}</p>}
          </>}
          {(sub||compare) && <>
            {field('subcontractUsd','Subcontract · complete lot $')}
            {field('subcontractRef','Subcontractor quote reference')}
            <small>Finished lot including material. Procurement time, extras and margin added once.</small>
          </>}
          {compare && <button className="rfq-primary" onClick={compareRoutes}>Compare with {policy.profile||'shop policy'}</button>}
        </div>}
        {plan?.contour && <div className="rfq-plan">
          <strong>Reviewed contour setup · {plan.revision.slice(0,10)}</strong>
          <p>{plan.contour.preform?'Enter preform cost per piece. ':''}Include mounting, inspection and outstanding work in Extra.</p>
          {plan.contour.pending.map(p=><small key={p}>{p}</small>)}
          {!line.fixture && <>{field('jawBlanksUsd','New jaw blanks · $ per pair')}
            <small>Includes {plan.contour.jawMinutes.toFixed(2)} min jaw feed once per lot.</small></>}
        </div>}
        {(making||compare) && !line.issue && (line.fixture || line.needsFixture || line.input.jawBlanksUsd&&!plan?.contour ? <section className="rfq-plan">
          <div className="rfq-summary"><strong>Jaws · {line.fixture?.decision??'Review required'}</strong>
            {!plan?.contour && <button onClick={detachFixture}>Remove review</button>}</div>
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
        </section> : line.evidence && !plan?.contour && <small>Reusing jaws? Add the shop’s reuse.json with the revised STEP.</small>)}
        {making && line.evidence?.error && <details><summary>CAM unavailable · review reason</summary><p>{line.evidence.error}</p></details>}
        {making && line.evidence?.geometryError && <p className="rfq-error">Geometry unavailable · {line.evidence.geometryError}</p>}
        {making && shape && <div className="rfq-plan">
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
        {making && plan && <div className="rfq-plan"><strong>{line.evidence?.file} · {plan.holding}</strong>
          <div>{plan.stockMm.join(' × ')} mm · {plan.feedMinutes.toFixed(2)} min feed</div>
          <small>{plan.tools.join(' / ')}</small></div>}
        {line.issue?<p className="rfq-error">{line.issue} Remove this row and retry.</p>:<>
          <div className="rfq-fields">{line.evidence?<label>Part<input readOnly value={line.input.part} title="Bound to the original STEP"/></label>:field('part','Part')}{field('quantity','Quantity','1')}{field('material','Material',compare?'Required':!making?'As supplied':'6061-T6')}
            {(making||compare) && <>
            {field('setups','Setups',String((making?line.amount?.setups:undefined)??plan?.setups??1))}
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
      {report.planning && <p className="rfq-error">Includes rough machining scenarios. Confirm feasibility and special operations with the shop.</p>}
      <pre>{reply(report)}</pre>
      <button onClick={()=>setDraft(false)}>Back</button> <button className="rfq-primary" onClick={()=>save('estimate.txt',reply(report))}>Download reply</button>
    </dialog>}
  </main>;
}
