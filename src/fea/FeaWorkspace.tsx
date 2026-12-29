import { useEffect, useRef, useState } from 'react';
import { Aetheris, type FeaResult, type RingResult } from '@aetheris/cad';
import solid from '../../../Aetheris/fixtures/Canonical/FEA/cantilever.firmament?raw';
import plate from '../../../Aetheris/fixtures/Canonical/FEA/layered-plate.firmament?raw';
import bar from '../../../Aetheris/fixtures/Canonical/FEA/Vibration/tuned-bars.firmament?raw';
import { saveFile } from '../platform/saveFile';
import { ContourView, fmt } from './ContourView';
import { RingView } from './RingView';
import { written } from './sound';
import { StudyFields, type StudyOutline } from './StudyFields';
import { WorkspaceTitle } from '../app/Workspaces';
import './fea.css';

type Study = 'current' | 'beam' | 'plate' | 'bar';
const names:Record<Exclude<Study,'current'>,string>={beam:'Cantilever',plate:'Perforated plate',bar:'Tuned bars'};
// The compiler decides what the source is. This only picks which question to send with it.
const isVibration = (text:string) => /\bAnalysis\s+Vibration\b/.test(text);
type Props = { open:boolean; standalone:boolean; reference:React.ReactNode; outline:StudyOutline; source:string; name:string; draft:(source:string)=>ReturnType<Aetheris['draftFea']>; onClose:()=>void };
const message = (e: unknown) => e instanceof Error ? e.message : 'Could not run the study. Check the source and try again.';

export default function FeaWorkspace({ open, standalone, reference, outline, source, name, draft, onClose }:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<{ worker?:Aetheris } | null>(null);
  const [study,select] = useState<Study>('current');
  const [texts,setTexts] = useState({current:standalone?source:'',beam:solid,plate,bar});
  const [saved,setSaved] = useState(texts);
  const [preparing,setPreparing] = useState(!standalone);
  const [generated,setGenerated] = useState(false);
  const [draftError,setDraftError] = useState('');
  const [failure,setFailure] = useState('');
  const [result,setResult] = useState<FeaResult>();
  const [ring,setRing] = useState<RingResult>();
  const [tone,setTone] = useState(0);
  const [running,setRunning] = useState(false);
  const [showInput,setShowInput] = useState(true);
  const text = texts[study];
  const label = study==='current'?name:names[study];
  function update(text:string) {
    invalidate();
    setTexts(old=>({...old,[study]:text}));
  }
  useEffect(()=>{
    if(!open)return;
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[open]);
  useEffect(()=>{

    let live=true;
    if(!standalone)draft(source).then(data=>{
      if (!live) return;
      setGenerated(data.generated);
      setTexts(old=>({...old,current:data.source}));
    }).catch(e=>{ if (live) setDraftError(message(e)); }).finally(()=>{ if (live) setPreparing(false); });
    return ()=>{
      live=false;
      active.current?.worker?.terminate();
      active.current=null;

    };
  },[source,draft,standalone]);

  function invalidate() {
    setResult(undefined); setRing(undefined); setTone(0); setFailure(''); setShowInput(true);
  }
  async function run(part?:string) {
    if (!text || active.current) return;
    const token: { worker?:Aetheris } = {};
    active.current=token;
    invalidate(); setRunning(true);
    try {
      const worker = token.worker = await Aetheris.create({ worker:true });
      if (token !== active.current) return;
      if (isVibration(text)) {
        const heard = await worker.ring(text,{part});
        if (token === active.current) { setRing(heard); setShowInput(false); }
        return;
      }
      const data = await worker.solveFea(text);
      if (token !== active.current) return;
      if (!data.stress.length && !data.displacement.length) throw new Error('Request Stress or Displacement in the study.');
      setResult(data); setShowInput(false);
    } catch (e) {
      if (token === active.current) setFailure(message(e));
    } finally {
      token.worker?.terminate();
      if (token === active.current) { active.current=null; setRunning(false); }
    }
  }
  function cancel() {
    active.current?.worker?.terminate(); active.current=null; setRunning(false);
  }
  const issue = failure || (study==='current' ? draftError : '');
  const peak = (rows:number[][], read:(row:number[])=>number) => fmt(rows.reduce((v,row)=>Math.max(v,read(row)),0));
  const vector = (values:number[]) => values.map(n=>fmt(Math.abs(n)<1e-8 ? 0 : n)).join(', ')+' N';
  if(!open)return null;
  async function save() {
    try {
      await saveFile(new Blob([text],{type:'text/plain'}),label.replace(/[^\w.-]/g,'_')+'-study.firmament');
      setSaved(old=>({...old,[study]:text}));
    } catch(e) { setFailure(message(e)); }
  }
  function close() {
    if(standalone && (Object.keys(texts) as Study[]).some(k=>texts[k]!==saved[k])
      && !window.confirm('Leave FEA and discard unsaved study changes?'))return;
    cancel();onClose();
  }
  return <dialog ref={dialog} aria-label="FEA workspace" className="fea-shell" onCancel={e=>{ e.preventDefault(); close(); }}
    onKeyDown={e=>{ e.stopPropagation(); if ((e.ctrlKey||e.metaKey) && e.key==='Enter') { e.preventDefault(); void run(); } }}>
    <header><button onClick={close}>{standalone?'← Home':'← Design'}</button><WorkspaceTitle area="FEA" mode={isVibration(text)?'Vibration':'Linear static'} part={label}/>
      <span role="status">{running ? 'Solving…' : ring ? ring.requirements.some(r=>r.verdict==='NotMet') ? 'Solved · not in tune' : ring.requirements.some(r=>r.verdict==='Unresolved') ? 'Solved · needs a finer grid' : 'Solved' : result ? result.study ? result.study.status==='converged' ? 'Solved · peak converged' : 'Solved · peak unresolved' : 'Solved · convergence unchecked' : issue ? 'Check study' : 'Setup'}</span>
    </header>
    <aside>
      <label>Study<select value={study} disabled={running} onChange={e=>{select(e.target.value as Study);invalidate();}}>
        <option value="current">Current · {name}</option>
        <optgroup label="Examples">
          <option value="beam">Cantilever · solid</option>
          <option value="plate">Perforated plate · layered</option>
          <option value="bar">Tuned bars · vibration</option>
        </optgroup>
      </select></label>
      {result && <section>
        <h2>{result.analysis}</h2>
        <p>{result.body} · {result.material}</p>
        <p>{result.size.map(fmt).join(' × ')} mm</p>
        <div className="fea-stats">
          {!!result.stress.length && <div>Peak von Mises<strong>{result.peak ? fmt(result.peak.mpa) : peak(result.stress,s=>s[3])} MPa</strong>{result.study?.error!=null && <small>estimated error {(100*result.study.error).toFixed(1)}%</small>}</div>}
          {!!result.displacement.length && <div>Max displacement<strong>{fmt(result.maximumDisplacement)} mm</strong></div>}
        </div>
        <dl>
          <dt>Solver</dt><dd>{result.mode==='LayeredPlate' ? 'Layered · experimental' : 'Solid · cut cells'}</dd>
          {result.study && <><dt>Study</dt><dd>{result.study.cycles} grids, {result.study.unknowns.toLocaleString('en')} unknowns</dd></>}
          <dt>{result.study ? 'Starting grid' : 'Base grid'}</dt><dd>{result.grid.join(' × ')}</dd>
          <dt>Iterations</dt><dd>{result.iterations}</dd>
          <dt>Supports</dt><dd>{result.supports.join(', ')}</dd>
          <dt>Loaded faces</dt><dd>{result.loads.join(', ') || '—'}</dd>
          <dt>Applied XYZ</dt><dd>{vector(result.applied)}</dd>
          <dt>Reaction XYZ</dt><dd>{vector(result.reaction)}</dd>
          <dt>Residual</dt><dd>{fmt(result.residualN)} N</dd>
        </dl>
        {result.study ? <>
          {result.study.status!=='converged' && <p className="fea-warning">The peak is not settled. {result.study.stopReason} Run <code>aetheris fea</code> for a finer study.</p>}
          {result.peak?.supportsMpa!=null && <p>Within {fmt(result.peak.clearance)} mm of a rigid restraint the stress reaches {fmt(result.peak.supportsMpa)} MPa. It has no finite value at the edge of a perfectly rigid support, so the peak leaves it out.</p>}
        </> : <p>Midplane motion and recovered face stress. Bore hoop stress is separate. Single-grid screening. Refine before using local peaks.</p>}
        {result.messages.map(m=><p key={m} className="fea-warning">{m}</p>)}
      </section>}
      {ring && <section>
        <h2>{ring.part ?? ring.analysis}</h2>
        <p>{ring.material} · {fmt(ring.massGrams)} g · {ring.support==='free'?'floating free':'held'}</p>
        {ring.parts.length>1 && <label>Part<select value={ring.part!} onChange={e=>void run(e.target.value)}>{ring.parts.map(p=><option key={p}>{p}</option>)}</select></label>}
        <table className="ring-tones"><thead><tr><th>Tone</th><th>Hz</th><th>Nearest note</th><th>To first</th></tr></thead>
          <tbody>{ring.tones.map((t,n)=><tr key={n} aria-selected={tone===n} onClick={()=>setTone(n)}><td>{n+1}</td><td>{t.hertz.toFixed(1)}</td><td>{written(t.note)} {t.cents>=0?'+':'−'}{Math.abs(t.cents).toFixed(0)} cents</td><td>{(t.hertz/ring.tones[0].hertz).toFixed(3)}</td></tr>)}</tbody></table>
        <p>The last refinement moved these tones by at most {Math.max(...ring.tones.map(t=>t.error)).toFixed(1)} cents. <code>aetheris fea</code> uses finer grids.</p>
        {ring.requirements.map(r=><p key={r.name} className={r.verdict==='Met'?undefined:'fea-warning'}>{r.verdict==='Met'?'✓':r.verdict==='NotMet'?'✗':'?'} {r.name}: {r.text}{r.verdict==='Unresolved'?', too close to tell on this grid':''}</p>)}
        <p>{ring.lossFactorAssumed?'How long it rings assumes':'It rings with'} a loss factor of {ring.lossFactor}. The sound leaves out the air, the room and what the part lies on.</p>
        {ring.messages.map(m=><p key={m} className="fea-warning">{m}</p>)}
      </section>}
      {issue && <p role="alert" className="fea-warning">{issue}</p>}
      {study==='current' && preparing && <p>Reading design…</p>}
      {(result||ring)&&<button aria-expanded={showInput} onClick={()=>setShowInput(!showInput)}>{showInput?'Show results':'Edit study'}</button>}
      {showInput&&!(study==='current'&&draftError)&&!(study==='current'&&preparing)&&<>
        {study==='current'&&generated&&<p className="fea-warning">Proposed load case. Check the material, fixed region and force before solving.</p>}
        <StudyFields key={study} text={text} outline={outline} disabled={running} update={update}/>
      </>}
      <footer>
        {running ? <button onClick={cancel}>Cancel solve</button> :
          <button className="fea-run" disabled={!text.trim()} onClick={()=>void run()}>Run analysis</button>}
        <button disabled={running || !text} onClick={()=>void save()}>Save study</button>
        <small>{standalone?'Save a working copy before leaving FEA.':'Study edits stay separate from Design. Save a copy before changing the model or leaving the project.'}</small>
      </footer>
    </aside>
    <main>{ring&&!showInput?<RingView job={ring} tone={tone} onTone={setTone}/>:result&&!showInput?<ContourView job={result}/>:
      running?<div className="fea-start"><h1>Solving {label}…</h1><progress/><p>Running locally. You can cancel this solve.</p></div>:
      study==='current'&&(preparing||draftError)?<div className="fea-start">
        <h1>{preparing?'Reading design…':'This design needs a study'}</h1>
        {!preparing&&<p>Start with one box or a rectangular plate with through openings. Open a self-contained Firmament analysis from Home or select an example under Study.</p>}
      </div>:<section className="study-editor">
        {study==='current'&&reference&&<section className="study-reference">
          {reference}<span>Design reference · study edits appear after solving</span>
        </section>}
        <div><h2>Study source</h2><span>N · mm · MPa</span></div>
        <textarea aria-label="Study source" spellCheck={false} value={text} onChange={e=>update(e.target.value)}/>
        <small>Fields and source edit the same working copy. Run analysis to refresh the contours. Ctrl + Enter</small>
      </section>}</main>
  </dialog>;
}
