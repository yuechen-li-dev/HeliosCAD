import { useEffect, useRef, useState } from 'react';
import { Aetheris, type ModelSession } from '@aetheris/cad';
import type { ThemeName } from '../app/types';
import type { ProjectSnapshot } from '../app/projectSnapshot';
import { isStep } from '../app/localProject';
import { saveFile } from '../platform/saveFile';
import { Viewport } from '../viewport/Viewport';
import { ready, reviewZip, runPlate, settings, type Baseline, type Review, type Settings } from './plateReview';
import './cam.css';
import './plate.css';

interface Props {
  model:ModelSession; theme:ThemeName; snapshot:()=>ProjectSnapshot; open:boolean;
  previous?:Baseline; initial?:Settings;
  close:()=>void;
  replace:(file:File,previous:Baseline|undefined,settings:Settings)=>Promise<void>;
}

function Jaws({result,index,previous}:{result:Review;index:number;previous?:Baseline}) {
  const {blank,cuts,setups}=result.baseline;
  const {plateCycle:{vise:v},name,flipped,transfer,holes}=setups[index];
  const pending=(h:string)=>!flipped && !holes.some(x=>x.name===h);
  const prior=previous?.setups.find(s=>s.name===name)?.plateCycle.vise;
  const oldHoles=previous?.cuts.filter(h=>!cuts.some(c=>c.x===h.x && c.y===h.y))??[];
  const w=blank.width, d=blank.depth;
  const jawWidth=v.fixed.blank.x1-v.fixed.blank.x0;
  const span=Math.max(w,jawWidth);
  return <section className="plate-jaws">
    <h3>{name.toUpperCase()} · {flipped?'Back face':'Top face'}</h3>
    <p>{flipped&&transfer?'Rotate 180° around X. Locate '+transfer.datumHole+' at X '+transfer.datumXY.x+', Y '+transfer.datumXY.y+'.':'Seat the pre-sized stock against the fixed jaw.'}</p>
    <svg viewBox={[-span/2-4,-d/2-14,span+8,d+28].join(' ')} role="img" aria-label={name+' plate, holes and jaw seats'}>
      <rect x={-w/2} y={-d/2} width={w} height={d} fill="#d4dfdf" stroke="#556d71" strokeWidth=".25"/>
      {[v.fixed,v.moving].map((jaw,i)=><g key={jaw.name} transform={i?'scale(1,-1)':''}>
        <rect x={-jawWidth/2} y={-d/2-7} width={jawWidth} height="7" fill="#2b545b"/>
        <rect x={-jawWidth/2} y={-d/2} width={jawWidth} height={jaw.seat} fill="#ac8138" opacity=".65"/>
        <text x="0" y={-d/2-2.4} fill="white" fontSize="3" textAnchor="middle"
          transform={i?'translate(0,'+( -d-7)+') scale(1,-1)':''}>{i?'Moving':'Fixed'} · {jaw.seat.toFixed(2)} mm</text>
      </g>)}
      {oldHoles.map(h=><circle key={'prior-'+h.name} cx={h.x} cy={flipped?h.y:-h.y}
        r={h.diameter/2} fill="none" stroke="#b7391e" strokeWidth=".38" strokeDasharray=".7 .55"/>)}
      {cuts.map(h=><g key={h.name} transform={'translate('+h.x+','+(flipped?h.y:-h.y)+')'}>
        {h.seatDiameter && <circle r={h.seatDiameter/2} fill="#a4bbc0" stroke="#466469" strokeWidth=".25" strokeDasharray={flipped?'1 1':undefined}/>}
        <circle r={h.diameter/2} stroke="#35505a" strokeWidth=".25" fill={pending(h.name)?'none':'white'} strokeDasharray={pending(h.name)?'1 1':undefined}/>
        <text y=".85" fontSize="2.4" textAnchor="middle" fill="#183239">{h.name.replace('Hole','')}</text>
      </g>)}
    </svg>
    <p>{flipped?'Dashed recesses underneath':setups.length===2?'Dashed holes drilled in OP20':'Top view'} · Gold seats · {v.opening.toFixed(1)} mm across jaw backs · {v.grip} mm grip</p>
    {oldHoles.length>0 && <p>Red outline · previous hole position</p>}
    {(['fixed','moving'] as const).map(side=>{
      const j=v[side], before=prior?.[side].seat;
      return <p key={side}>{side==='fixed'?'Fixed':'Moving'} jaw · {j.contactArea} mm² contact
        {before!==undefined && before!==j.seat && <strong> · seat {before.toFixed(2)} → {j.seat.toFixed(2)} mm</strong>}
        {j.limitingHole?' · relieved for '+j.limitingHole:''}</p>;
    })}
  </section>;
}

function Summary({result,previous}:{result:Review;previous?:Baseline}) {
  const {baseline:b,job,nest}=result;
  return <div className="plate-summary">
    {previous && <section className="plate-delta">
      <small>{previous.file} → {b.file}</small>
      <h2>{result.reuse?'Same jaw profiles fit':'Different jaws required'}</h2>
      {result.changes.map(line=><p key={line}>{line}</p>)}
      <p>{result.reuse?'The same jaws passed the new seating and clearance checks. Confirm actual jaw condition.':'Use the new jaw models and re-establish the work offsets.'} Repeat registration, probe qualification and feature measurements.</p>
    </section>}
    <small>Machining · {b.setups.length===2?'OP10 → flip → OP20':'OP10'}</small>
    <h2>{b.blank.width} × {b.blank.depth} × {+(b.blank.top-b.blank.bottom).toFixed(3)} mm blank</h2>
    <p>{job.controller?.events} controller events replayed · {job.verification?.removed.toFixed(2)} mm³ removed · Cutter, shank and holder checked against the vise</p>
    <div className="plate-plans">{b.setups.map((s,i)=><Jaws key={s.name} result={result} index={i} previous={previous}/>)}</div>
    <small>Inspection · separate nest</small>
    {nest && <><h2>{nest.report.rankByDatum.at(-1)}/6 constraints · {nest.report.checks.filter(c=>c.reachable).length}/{nest.report.checks.length} reachable</h2>
      <p>{nest.report.geometryOnly?'Access trial only. A is the underside, B is −X and C is −Y. Confirm these proposed datums and add drawing limits in Design.':'Uses the part’s semantic PMI. Check sampling and measurement uncertainty separately.'}</p></>}
    <p>Review only. Confirm preload, work offsets, actual tooling and machine limits before use.</p>
  </div>;
}

export default function PlateCam({model,theme,snapshot,open,previous,initial,close,replace}:Props) {
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const active=useRef<{worker?:Aetheris}|null>(null);
  const [opts,setOpts]=useState(initial??settings);
  const [result,setResult]=useState<Review>();
  const [fixture,setFixture]=useState<string>();
  const [page,setPage]=useState('Part');
  const [status,setStatus]=useState('');
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [file]=useState(()=>Object.keys(snapshot().documents).find(isStep));
  const busy=!!status;
  const nest=result?.nest;
  const valid=result&&!error&&ready(result);
  useEffect(()=>{
    if(!open)return;
    const node=dialog.current!;
    node.showModal();
    return ()=>{node.close(); active.current?.worker?.terminate(); active.current=null};
  },[open]);
  function invalidate(){
    setResult(undefined);setError('');setNotice('');
    if(page!=='Nest source')setPage('Part');
  }
  function change<K extends keyof Settings>(key:K,value:Settings[K]){
    invalidate();setOpts({...opts,[key]:value});
  }
  async function verify(){
    if(active.current)return;
    const token:{worker?:Aetheris}={};
    active.current=token;
    invalidate();setPage('Part');setStatus('Recovering holes and planning setups…');
    try{
      const worker=token.worker=await Aetheris.create({worker:true});
      if(active.current!==token)return;
      const next=await runPlate(worker,snapshot(),opts,fixture,previous,msg=>{if(active.current===token)setStatus(msg)});
      if(active.current!==token)return;
      setResult(next);
      setPage(next.nest?.report.needsReview?'Inspection':'Summary');
    }catch(e){if(active.current===token)setError(e instanceof Error?e.message:'Could not check this STEP.')}
    finally{token.worker?.terminate();if(active.current===token){active.current=null;setStatus('')}}
  }
  async function swap(f:File){
    const baseline=valid?result.baseline:previous;
    if(fixture!==undefined &&
       !window.confirm('Replacing the STEP will discard your nest edits. Continue?'))return;
    setStatus('Opening revision…');setNotice('');
    try{await replace(f,baseline,opts)}
    catch(e){setError(e instanceof Error?e.message:'Could not read the new plate.')}
    finally{setStatus('')}
  }
  async function download(){
    if(!valid)return;
    setStatus('Packaging verified files…');
    try {
      const blob=await reviewZip(result,previous);
      if(!dialog.current?.open)return;
      await saveFile(blob,'plate-'+result.baseline.revision.slice(0,10)+'.zip');
      setNotice('Download requested. Open review.html and inspection/review.html.');
    }catch(e){setNotice(e instanceof Error?e.message:'Download failed.')}
    finally{setStatus('')}
  }
  const field=(key:'grip'|'seat'|'ball'|'stem'|'reach',label:string)=><label>{label}<input aria-label={label} inputMode="decimal" value={opts[key]} onChange={e=>change(key,e.target.value)}/>mm</label>;
  if(!open)return null;
  return <dialog className="cam-shell plate-shell" aria-label="CAM workspace" ref={dialog}
    onCancel={e=>{e.preventDefault();if(!busy)close()}} onKeyDown={e=>e.stopPropagation()}>
    <header><button disabled={busy} onClick={close}>← Design</button><strong>CAM</strong><b>{file}</b>
      <button disabled={busy} onClick={()=>input.current?.click()}>Replace STEP…</button>
      <input ref={input} aria-label="Replacement STEP" type="file" hidden accept=".stp,.step" onChange={e=>{
        const f=e.target.files?.[0];e.target.value='';if(f)void swap(f);
      }}/>
      <span className="cam-state" role="status">{status||(valid?(nest?.report.geometryOnly?'Verified · access only (no PMI)':'Nominal checks passed'):result||error?'Needs review':'Unchecked')}</span>
    </header>
    <aside>
      <div className="plate-scroll">
        {previous && <p className="plate-revision">Comparing with {previous.file} · {previous.revision.slice(0,8)}{!result?'\nRegenerate before exporting.':''}</p>}
        <small>01 / Machining</small><h2>Vise &amp; soft jaws</h2>
        <fieldset disabled={busy}>
          <select aria-label="Machining setups" value={opts.flip?'flip':'single'} onChange={e=>change('flip',e.target.value==='flip')}>
            <option value="flip">Two setups · flip about X</option><option value="single">One setup · top only</option>
          </select>
          <p>{opts.flip?'Needs an off-centre recessed hole to register the flip.':'Uses the finished underside as supplied.'}</p>
          {field('grip','Grip height')}{field('seat','Preferred seat')}
          <p>ReviewMill · 6061-T6 · LinuxCNC</p>
          <hr/><small>02 / Inspection</small><h2>Locator nest</h2>
          {field('ball','Ball diameter')}{field('stem','Stem diameter')}{field('reach','Probe reach')}
          <label><input type="checkbox" checked={!opts.topOnly} onChange={e=>change('topOnly',!e.target.checked)}/>Allow side entry below</label>
          <p>Uses semantic PMI when available. Without PMI, checks access only.</p>
          {(fixture!==undefined || nest) && <button onClick={()=>{setFixture(fixture??nest?.fixtureSource);setPage('Nest source')}}>Edit nest source</button>}
        </fieldset>
      </div>
      <footer>
        {notice && <p role="status">{notice}</p>}
        <button className="cam-primary" disabled={busy} onClick={()=>void verify()}>{previous?'Regenerate & verify':'Generate & verify'}</button>
        <button disabled={!valid||busy} onClick={()=>void download()}>Download review package (.zip)</button>
      </footer>
    </aside>
    <main className="plate-main">
      <nav>{['Part',...(result?['Summary','Machining',...(nest?['Inspection']:[])]:[]),...(fixture!==undefined?['Nest source']:[])].map(t=>
        <button key={t} disabled={busy} aria-pressed={page===t} onClick={()=>setPage(t)}>{t}</button>)}
        {result&&<code>Revision {result.baseline.revision.slice(0,10)}</code>}</nav>
      {(error||result?.inspectionError||nest?.report.needsReview)&&<div className="plate-error" role="alert">
        <b>Export blocked</b> · {error||result?.inspectionError||nest?.report.problems[0]||nest?.report.checks.find(c=>!c.reachable)?.blockers[0]||nest?.report.checks.find(c=>c.review)?.review||'Resolve the flagged inspection rows.'}
        {opts.flip&&/off.cent[er]/i.test(error)&&<button onClick={()=>change('flip',false)}>Use one setup</button>}
      </div>}
      {page==='Part'&&<><div className="cam-part">
        <Viewport model={model} theme={theme} displayMode="edges" selectedEntityId={null} selectedTopologyId={null}
          selectionMode="face" onSelect={()=>{}} pmiStyle="markers" pmiAnnotations={[]} viewMode="perspective" viewCommand="iso-1"/>
      </div><div className="plate-intro"><small>STEP · drilled plate</small>
        <h2>{busy?status:'Check the part and both fixtures'}</h2>
        <p>Use a centred rectangular plate with through holes, counterbores or countersinks. The package includes jaw and nest solids, editable sources, NC replay and check results.</p>
      </div></>}
      {page==='Summary'&&result&&<Summary result={result} previous={previous}/>}
      {page==='Machining'&&result&&<iframe sandbox="allow-scripts" title="Machining review" srcDoc={result.build.reviewHtml}/>}
      {page==='Inspection'&&nest&&<iframe sandbox="allow-scripts" title="Inspection review" srcDoc={nest.reviewHtml.replace('</style>','header a{display:none}</style>')}/>}
      {page==='Nest source'&&<><div className="plate-intro"><button disabled={busy} onClick={()=>{setFixture(undefined);invalidate();setPage('Part')}}>Reset to automatic</button>
        <p>Edit the support lift, pad locations and stops. Generate again to check the compiled geometry.</p></div>
        <textarea aria-label="Inspection nest source" disabled={busy} spellCheck={false} value={fixture} onChange={e=>{invalidate();setFixture(e.target.value)}}/></>}
    </main>
  </dialog>;
}
