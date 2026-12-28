import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import { WorkspaceTitle } from '../app/Workspaces';
import {Aetheris} from '@aetheris/cad';
import {isStep} from '../app/localProject';
import example from '../../fixtures/cam/Profile.step?raw';
import exampleRevision from '../../fixtures/cam/Profile-Recut.step?raw';
import {saveFile} from '../platform/saveFile';
import QuoteWorkspace from '../quote/QuoteWorkspace';
import {ContourScene} from './ContourScene';
import {contourQuote,contourZip,defaults,runContour,type ContourResult,type Installed,type Part} from './contourReview';
import './contour.css';

const tabs=['Grip','Jaw machining','OP10','Flip & OP20','Inspection','Revision'] as const;
const fmt=(n:number)=>+n.toFixed(3);
function Details({job,stage}:{job:ContourResult;stage:number}) {
  const {fit,mounted,turn,nest,prior,reuse}=job;
  const {pair}=fit,f=mounted.fixture,t=turn.verification.transfer;
  const setup=job.setups[stage-1];
  return <div className="fixture-details">
    {stage===0&&<>
      <h2>{pair.opening} mm opening</h2><p>{pair.grip} mm grip · {pair.cirChecks} CIR checks</p>
      {[pair.fixed,pair.moving].map((j,i)=><section key={i}><b>{i?'Moving':'Fixed'} jaw</b>
        <p>{fmt(j.contactArea)} mm² nominal contact<br/>{fmt(j.seat)} mm seat · {fmt(j.wall)} mm wall</p>
        <small>Contact faces {j.contactFaces.map(id=>'#'+id).join(', ')}</small></section>)}
      <h3>{pair.stop?'Ø'+pair.stop.diameter+' mm locator':'Planar restraint'}</h3><p>{fit.location}</p>
      <p>Gold marks contact. Check relief at the remaining faces and confirm physical clamping.</p>
    </>}
    {setup&&<>
      <h2>{stage===1?'Mounted pair':setup.name}</h2>
      <p>{setup.program.events.length} events · {setup.process.timing.feedMinutes.toFixed(2)} min feed<br/>
        G54 at {setup.origin.map(fmt).join(', ')} mm</p>
      <p>{setup.tools.map(tool=>tool.name+' Ø'+tool.cutter.diameter).join(' · ')}</p>
      {prior&&<p className="fixture-warning">Reference motion only. This comparison issues no programs.</p>}
    </>}
    {stage===1&&<>
      <h3>Preload spacer</h3>
      <p>{fmt(f.clearance)} mm clearance · cutter, shank and holder checked</p>
      <p>{f.mount.preloadNewtons} N declared load<br/>{fmt(f.freeGap)} → {fmt(f.loadedGap)} mm gap<br/>
        {fmt(f.screwEngagement)} mm nominal screw engagement</p>
      <p>Prepared receivers and drilled blanks required. Verify fasteners, offsets and calibration independently.</p>
      {mounted.stock.map((s,i)=><section key={i}><b>{i?'Moving':'Fixed'} · {s.status}</b><p>{fmt(s.removed)} mm³ removed</p></section>)}
      <p>Spacer installed for jaw cutting only. Remove before loading the part.</p>
    </>}
    {stage===2&&<>
      <h3>Bonded support</h3><p>{turn.supply}</p>
      <p>Supplier underside up. Review adhesion and breakthrough relief.</p>
      <h3>Transfer stock</h3><p>{fmt(t.remainingVolume)} mm³ after actual OP10 sweeps at {turn.verification.pitch} mm pitch.</p>
    </>}
    {stage===3&&<>
      <h3>Turn 180° around X</h3><p>{fit.location}</p>
      <p>{t.registration.datumHole} at X {fmt(t.registration.datumXY.x)}, Y {fmt(t.registration.datumXY.y)} mm</p>
      <p>{t.fixedSupportColumns.toLocaleString()} fixed and {t.movingSupportColumns.toLocaleString()} moving seat samples.</p>
      <p>OP20 origin in the jaw program frame<br/>{[turn.backOriginInJaws.xy.x,turn.backOriginInJaws.xy.y,turn.backOriginInJaws.z].map(fmt).join(', ')} mm</p>
      <p>Face from supplier Z {setup.origin[2]} to {turn.top} mm. Verify physical seating and the new work offset.</p>
    </>}
    {stage===4&&<>
      <h2>{nest?.report.geometryOnly?'Access trial':'Inspection nest'}</h2>
      {nest?<><p>{nest.report.located?'Located':'Incomplete restraint'} · {nest.report.allReachable?'All probes reach':'Check blocked probes'}</p>
        <p>Datum ranks {nest.report.rankByDatum.join(' / ')}</p>
        <p>{nest.report.geometryOnly?'No semantic inspection requirements were qualified. Confirm dimensions, tolerances and datums.':nest.report.assumptions}</p>
        {nest.report.problems.map(p=><p key={p}>{p}</p>)}</>:<p>{job.inspectionError}</p>}
    </>}
    {stage===5&&<>
      <h2>{reuse?reuse.decision+' jaws':'New jaw pair'}</h2>
      <p>{reuse?.reason??'Choose a revised STEP to compare both installed shoulders and registration against this job.'}</p>
      {reuse?.decision==='Recut'&&<strong>{fmt(job.changes.reduce((sum,j)=>sum+(j.recutVolumeMm3??0),0))} mm³ total recut</strong>}
      {reuse&&<p>New build · {fmt(reuse.newFeedMinutes)} min feed<br/>
        Reuse · {reuse.decision==='Keep'?'no machining':reuse.decision==='Recut'?'full shoulder pass':'unavailable'}</p>}
      <p>Reconfirm wear, support and datum registration. Start a new setup for a new-build program.</p>
    </>}
  </div>;
}

function Revision({job}:{job:ContourResult}){
  return <div className="fixture-revision">
    <small>Revision comparison</small><h2>{job.prior?.part.file??'Initial setup'} → {job.part.file}</h2>
    {job.changes.map(j=><section key={j.jaw}><h3>{j.jaw}</h3>
      <p>Cut {fmt(j.cutMm)} mm · Missing {fmt(j.missingMm)} mm</p>
      {j.recutVolumeMm3!=null&&<b>{fmt(j.recutVolumeMm3)} mm³ to remove</b>}
    </section>)}
    <p>{job.reuse?.reason??'This job is the reference for the next STEP revision.'}</p>
    <p>Shop · {job.settings.profile} / {job.settings.mount}</p>
    <small>STEP · {job.digest.slice(0,16)}<br/>Job · {job.revision.slice(0,16)}</small>
  </div>;
}

export default function ContourWorkspace({initial,close}:{initial?:Part;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null);
  const active=useRef<Aetheris|null>(null);
  const [part,setPart]=useState(initial);
  const [settings,configure]=useState(defaults);
  const [prior,install]=useState<Installed>();
  const [result,review]=useState<ContourResult>();
  const [stage,go]=useState(0);
  const [status,progress]=useState('');
  const [error,fail]=useState('');
  const [quoting,quote]=useState(false);
  const [shopOpen,editShop]=useState(false);
  const [nestSource,editNest]=useState<string>();
  const [nestOpen,showNest]=useState(false);
  const revision=useRef(false);
  const busy=!!status;
  useEffect(()=>{
    const node=dialog.current!;node.showModal();
    return ()=>{active.current?.terminate();node.close()};
  },[]);
  function invalidate(){
    review(undefined);fail('');go(0);
  }
  function openFile(compare:boolean){
    revision.current=compare;input.current?.click();
  }
  async function load(file:File){
    if(busy)return;
    progress('Opening STEP…');
    try {
      if(!isStep(file.name)||file.size>8000000)throw Error('Choose a single STEP up to 8 MB.');
      const text=await file.text();
      const baseline=revision.current?(prior??result):undefined;
      if(revision.current&&!baseline)throw Error('Verify the original part first.');
      install(baseline&&{part:baseline.part,files:baseline.files,settings:baseline.settings});
      invalidate();editNest(undefined);showNest(false);editShop(false);setPart({file:file.name,text});
    }catch(e){invalidate();fail(String(e))}
    finally{progress('')}
  }
  async function generate(){
    if(!part||busy)return;
    invalidate();editShop(false);showNest(false);progress('Starting local kernel…');
    try{
      const worker=active.current=await Aetheris.create({worker:true});
      const next=await runContour(worker,part,settings,prior,progress,nestSource);
      review(next);go(next.reuse?5:0);
    }catch(e){fail(e instanceof Error?e.message:String(e))}
    finally{active.current?.terminate();active.current=null;progress('')}
  }
  async function download(){
    if(!result||busy)return;
    progress('Packing the review…');
    try{await saveFile(await contourZip(result),'contour-'+result.revision.slice(0,10)+'.zip')}
    catch(e){fail(String(e))}finally{progress('')}
  }
  const job=result;
  const demo=job&&!prior&&part?.text===example;
  return createPortal(<dialog ref={dialog} className="fixture" aria-label="Contour manufacturing review"
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();e.stopPropagation();if(!busy&&!quoting)close()}}>
    {quoting&&job?<QuoteWorkspace initial={contourQuote(job)} close={()=>quote(false)}/>:<>
      <header><button disabled={busy} onClick={close}>{initial?'← Plate milling':'← Home'}</button>
        <WorkspaceTitle area="CAM" mode="Contour jaws" part={part?.file??'New job'}/>
        <button disabled={busy} onClick={()=>openFile(false)}>{part?'New STEP…':'Open STEP…'}</button>
        <button disabled={busy||(!job&&!prior)} onClick={()=>openFile(true)}>Compare revision…</button>
        {demo&&<button disabled={busy} onClick={()=>{revision.current=true;void load(new File([exampleRevision],'Profile-Recut.step'))}}>Try R3.5 revision</button>}
        <input hidden ref={input} aria-label="Contour STEP" type="file" accept=".step,.stp" onChange={e=>{
          const f=e.target.files?.[0];e.target.value='';if(f)void load(f);
        }}/>
      </header>
      <div className="fixture-body">
        <aside>
          <fieldset disabled={busy||!!prior} onChange={invalidate}>
            <small>01 / Workholding</small>
            <h2>Setup</h2>
            <label>Starting stock<select value={settings.stock} onChange={e=>configure({...settings,stock:e.target.value==='billet'?'billet':'preform'})}>
              <option value="billet">Rectangular billet</option><option value="preform">Profiled preform</option></select></label>
            <label>Shop instance<input list="contour-shops" value={settings.profile} onChange={e=>configure({...settings,profile:e.target.value})}/></label>
            <datalist id="contour-shops"><option>Production</option><option>SmallBore</option><option>Prototype</option></datalist>
            <label>Mount<input value={settings.mount} onChange={e=>configure({...settings,mount:e.target.value})}/></label>
            <label>Locator Ø · mm<input placeholder="None" inputMode="decimal" value={settings.stop} onChange={e=>configure({...settings,stop:e.target.value})}/></label>
            <button onClick={()=>{editShop(!shopOpen);showNest(false)}}>{shopOpen?'Close editor':'Edit shop'}</button>
            <button onClick={()=>{configure(defaults);invalidate();editShop(false)}}>Reset</button>
            <details className="fixture-presets">
              <summary>Preform &amp; locator preset</summary>
              <p>For sharp inside corners, supply a profiled blank. Check the locator size and drill inventory.</p>
              <button onClick={()=>{configure({...settings,stock:'preform',profile:'SmallBore',stop:'3'});invalidate()}}>Preform · SmallBore · Ø3 stop</button>
            </details>
          </fieldset>
          {prior&&<section><b>Installed reference</b><p>{prior.part.file}</p>
            <button disabled={busy} onClick={()=>{install(undefined);invalidate()}}>Start fresh on this STEP</button></section>}
          {nestSource!==undefined&&<section>
            <button disabled={busy} onClick={()=>{editShop(false);showNest(true)}}>Reopen nest source</button>
            <button disabled={busy} onClick={()=>{editNest(undefined);showNest(false);invalidate()}}>Reset nest</button>
          </section>}
          <div className="fixture-actions">
            <button className="fixture-primary" disabled={!part||busy} onClick={generate}>{prior?'Verify revision':'Generate & verify'}</button>
            <button disabled={!job||busy} onClick={()=>quote(true)}>Quote this job</button>
            <button disabled={!job||busy} onClick={download}>Download review ZIP</button>
            <small>Software review only · No machine connection</small>
          </div>
        </aside>
        <div className="fixture-main">
          <nav>{tabs.map((t,i)=><button key={t} disabled={!job||busy} aria-pressed={!shopOpen&&!nestOpen&&stage===i}
            onClick={()=>{go(i);editShop(false);showNest(false)}}>{t}</button>)}</nav>
          <div className="fixture-status" role="status">{status||(error?'Needs review':'')||(job?
            (job.reuse?job.reuse.decision+' jaws · comparison only':'Jaw and part motion replayed')+
            (prior||job.pending.length?' · Programs withheld':' · LinuxCNC review'):'Awaiting verification')}</div>
          {error&&<p role="alert" className="fixture-warning">{error}</p>}
          {job?.pending.map(p=><p className="fixture-warning" key={p}>{p}</p>)}
          {job?.displayError&&<p className="fixture-warning">3D unavailable · {job.displayError}</p>}
          {shopOpen||nestOpen?<div className="fixture-editor">
            <button onClick={()=>{editShop(false);showNest(false)}}>Close editor</button>
            <textarea spellCheck={false} aria-label="Firmament source" value={shopOpen?settings.shop:nestSource}
              onChange={e=>{invalidate();if(shopOpen)configure({...settings,shop:e.target.value});else editNest(e.target.value)}}/>
          </div>:job?<div className="fixture-review">
            {stage===0?<img alt="Contact and relief at grip height" src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(job.files['fit.svg'])}/>:
            stage===4?<div className="fixture-editor">{job.nest&&<>
              <button onClick={()=>{editNest(job.nest!.fixtureSource);showNest(true)}}>Edit nest source</button>
              <iframe sandbox="allow-scripts" title="Inspection nest" srcDoc={job.nest.reviewHtml}/>
            </>}{!job.nest&&<section className="fixture-revision"><h2>Inspection fixture unavailable</h2>
                <p>{job.inspectionError}</p><p>Review the actual part and design a separate nest. Do not assume the machining jaws locate the part for inspection.</p>
              </section>}</div>:stage===5?<Revision job={job}/>:<ContourScene key={stage} job={job} index={stage-1}/>}
            <Details job={job} stage={stage}/>
          </div>:<div className="fixture-intro">
            <small>{prior?'Compare to installed hardware':'Two setups · One job'}</small>
            <h1>{busy?'Checking the job…':part?prior?'Verify the revised part':'Review the setup':'Start with a STEP'}</h1>
            <p>{busy?status:part?'Generate the jaw pair, check the mounted cuts, transfer OP10 stock and try the inspection nest.':'Choose a single solid with a constant gripping band. Files stay on this device.'}</p>
            {!busy&&!part&&<button className="fixture-primary" onClick={()=>openFile(false)}>Choose part…</button>}
            {!busy&&!part&&<button onClick={()=>{configure(defaults);setPart({file:'Profile.step',text:example})}}>Example · Rounded plate</button>}
            {!busy&&error&&<p>Check the stock type, shop tooling and locator above. For straight-sided drilled stock use Design → CAM → plate setup.</p>}
          </div>}
        </div>
      </div>
    </>}
  </dialog>,document.body);
}
