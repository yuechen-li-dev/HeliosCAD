import { useEffect, useRef, useState } from 'react';
import { Aetheris, type FeaResult } from '@aetheris/cad';
import solid from '../../../Aetheris/fixtures/Canonical/FEA/cantilever.firmament?raw';
import plate from '../../../Aetheris/fixtures/Canonical/FEA/layered-plate.firmament?raw';
import { saveFile } from '../platform/saveFile';
import { ContourView, fmt } from './ContourView';
import './fea.css';

type Study = 'current' | 'beam' | 'plate';
type Props = { source:string; name:string; draft:(source:string)=>ReturnType<Aetheris['draftFea']>; onClose:()=>void };
const message = (e: unknown) => e instanceof Error ? e.message : 'Could not run the study. Check the source and try again.';

export default function FeaWorkspace({ source, name, draft, onClose }:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<{ worker?:Aetheris } | null>(null);
  const [study,select] = useState<Study>('current');
  const [texts,setTexts] = useState({current:'',beam:solid,plate});
  const [preparing,setPreparing] = useState(true);
  const [generated,setGenerated] = useState(false);
  const [draftError,setDraftError] = useState('');
  const [failure,setFailure] = useState('');
  const [result,setResult] = useState<FeaResult>();
  const [running,setRunning] = useState(false);
  const [showInput,setShowInput] = useState(true);
  const text = texts[study];
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    let live=true;
    draft(source).then(data=>{
      if (!live) return;
      setGenerated(data.generated);
      setTexts(old=>({...old,current:data.source}));
    }).catch(e=>{ if (live) setDraftError(message(e)); }).finally(()=>{ if (live) setPreparing(false); });
    return ()=>{
      live=false;
      active.current?.worker?.terminate();
      active.current=null;
      node.close();
    };
  },[source,draft]);

  function invalidate() {
    setResult(undefined); setFailure(''); setShowInput(true);
  }
  async function run() {
    if (!text || active.current) return;
    const token: { worker?:Aetheris } = {};
    active.current=token;
    invalidate(); setRunning(true);
    try {
      const worker = token.worker = await Aetheris.create({ worker:true });
      if (token !== active.current) return;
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
  return <dialog ref={dialog} aria-label="FEA workspace" className="fea-shell" onCancel={e=>{ e.preventDefault(); onClose(); }}
    onKeyDown={e=>{ e.stopPropagation(); if ((e.ctrlKey||e.metaKey) && e.key==='Enter') { e.preventDefault(); void run(); } }}>
    <header><button onClick={onClose}>← Design</button><strong>FEA</strong> Linear elastic
      <span role="status">{running ? 'Solving…' : result ? result.study ? result.study.status==='converged' ? 'Solved · peak converged' : 'Solved · peak unresolved' : 'Solved · convergence unchecked' : issue ? 'Check study' : 'Setup'}</span>
    </header>
    <aside>
      <label>Study<select value={study} disabled={running} onChange={e=>{select(e.target.value as Study);invalidate();}}>
        <option value="current">Current · {name}</option>
        <option value="beam">Cantilever · solid</option>
        <option value="plate">Perforated plate · layered</option>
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
      {issue && <p role="alert" className="fea-warning">{issue}</p>}
      {study==='current' && preparing && <p>Reading design…</p>}
      {(study!=='current' || (!preparing && !draftError)) && <>
        {result && <button aria-expanded={showInput} onClick={()=>setShowInput(!showInput)}>{showInput ? 'Hide source' : 'Edit study'}</button>}
        {showInput && <>
          <p>{study==='current' ? generated ? 'Proposed cantilever · 6061-T6 aluminum, fixed −X, −10 N in Z at +X. Review the assumptions below.' : 'Using the declared analysis.' : study==='plate' ? 'A36 steel · 1.6 N upward at the free end. Experimental layered solver.' : '6061-T6 aluminum · 100 N transverse tip load.'}</p>
          <textarea aria-label="Study source" spellCheck={false} disabled={running} value={text}
            onChange={e=>{ invalidate(); setTexts({...texts,[study]:e.target.value}); }}/>
        </>}
      </>}
      <footer>
        {running ? <button onClick={cancel}>Cancel solve</button> :
          <button className="fea-run" disabled={!text.trim()} onClick={run}>Run analysis</button>}
        <button disabled={running || !text} onClick={()=>void saveFile(new Blob([text],{type:'text/plain'}),'study.firmament').catch(e=>setFailure(message(e)))}>Save study</button>
        <small>Separate working copy. Save edits before leaving FEA.</small>
      </footer>
    </aside>
    <main>{result ? <ContourView job={result}/> : <div className="fea-start">
      <small>LINEAR STATIC &nbsp; / &nbsp; N · mm · MPa</small>
      <h1>{running ? 'Solving the load case…' : 'Explore stress and displacement'}</h1>
      {running ? <><progress/><p>Running locally in a worker. You can cancel this solve.</p></> :
        <><p>Use a box or rectangular plate with through openings. Review the material, restraints and force before solving. Choose a sample to try a different model.</p>
        <button onClick={()=>{ select('beam'); invalidate(); }}>Solid cantilever</button>
        <button onClick={()=>{ select('plate'); invalidate(); }}>Perforated plate</button></>}
    </div>}</main>
  </dialog>;
}
