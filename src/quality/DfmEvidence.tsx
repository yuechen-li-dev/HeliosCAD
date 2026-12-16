import { useEffect, useState } from 'react';
import type { CharacteristicPlan } from '@aetheris/cad';
import type { ProjectSnapshot } from '../app/projectSnapshot';
import type { Result } from '../cam/bearingMount';
import { saveFile } from '../platform/saveFile';
import type { AnalyzeCapability, Run } from './capability';
import { baselineId, inspectionRows, type RecordSet, type Row } from './inspection';
import { checkCitation, cite, eligible, fingerprint, verifyRun, withdraw, type JobScope } from './dfm';
import { records } from './records';
import './dfm.css';

interface Props {
  data:RecordSet; update:(next:RecordSet)=>void; rows:Row[]; run:Run;
  analyze:AnalyzeCapability; job?:JobScope|null;
}

export function DfmEvidence({run,rows,data,update,analyze,job=null}:Props) {
  const [checked,setChecked]=useState<{run:Run;hash:string}>();
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const [now,tick]=useState(Date.now);
  const hash=checked?.run===run?checked.hash:'';
  const entries=data.citations?.filter(c=>c.study===run.name && c.jobHash===(job?.hash??null))??[];
  const current=entries.find(c=>checkCitation(c,run,hash,job,now)==='Current');
  const blocked=eligible(run,data.baseline,rows);
  useEffect(()=>{
    if(blocked) return;
    let live=true;
    void verifyRun(run,data,rows,analyze).then(value=>{if(live)setChecked({run,hash:value});})
      .catch(e=>{if(live)fail(e.message);});
    return ()=>{live=false;};
  },[run,analyze,blocked,rows,data]);
  useEffect(()=>{
    if(!current) return;
    const timer=setTimeout(()=>tick(Date.now()),Math.min(2147483647,Math.max(1,Date.parse(current.expires)-Date.now())));
    return ()=>clearTimeout(timer);
  },[current,now]);
  async function work(action:()=>Promise<void>) {
    setBusy(true); fail('');
    try { await action(); tick(Date.now()); }
    catch(e){fail(e instanceof Error?e.message:'Review failed.');}
    finally{setBusy(false);}
  }
  return <section className="dfm" aria-label="DFM evidence">
    <h3>DFM evidence · {job?'CAM job':'design review'}</h3>
    <p>{run.characteristic} · {run.process} · {run.lot} · {run.policyName}</p>
    {job && <p>Confirm this study applies to {job.label}. The citation covers only these job inputs and program.</p>}
    <p>Measured Cpk {run.result.within.critical?.toFixed(3)??'—'} · Ppk {run.result.overall.critical?.toFixed(3)??'—'}.
      Empirical evidence leaves declared process limits, tooling and posting checks unchanged.</p>
    {blocked?<p>{blocked}</p>:!hash&&!error?<p>Rechecking saved study…</p>:null}
    {error && <p role="alert">{error}</p>}
    {hash && !blocked && <>
      {entries.map(c=><div key={c.created}>
        <b>{checkCitation(c,run,hash,job,now)}</b> · {c.scope} · {c.reviewer} · expires {c.expires.slice(0,10)} UTC
        {c.withdrawn && <p>{c.withdrawn.reason} · {c.withdrawn.time}</p>}
      </div>)}
      {current?<><button type="button" disabled={busy} onClick={()=>void work(async()=>{
        const fresh=await records(data.baseline);
        if(fresh.version!==data.version || checkCitation(current,run,hash,job)!=='Current')
          throw new Error('The citation expired or the record changed. Reopen this review.');
        await saveFile(new Blob([JSON.stringify({citation:current,run},null,2)],{type:'application/json'}),'DFM-evidence.json');
      })}>Download citation</button>
      <form onSubmit={e=>{
        e.preventDefault();const reason=String(new FormData(e.currentTarget).get('reason'));
        void work(async()=>update(await withdraw(data,current,reason)));
      }}><label>Withdrawal reason<input required name="reason" maxLength={300}/></label><button disabled={busy}>Withdraw citation</button></form></>:
      <form onSubmit={e=>{
        e.preventDefault();const fields=new FormData(e.currentTarget);
        void work(async()=>update(await cite(data,run,hash,job,String(fields.get('reviewer')),String(fields.get('scope')),String(fields.get('expiry')))));
      }}>
        <label>Applicability<input required name="scope" maxLength={500} placeholder="Material, operation, setup and restrictions"/></label>
        <label>DFM reviewer<input required name="reviewer" maxLength={100}/></label>
        <label>Expires at 00:00 UTC<input type="date" name="expiry" required/></label>
        <button disabled={busy}>Cite for {job?'this job':'design review'}</button>
      </form>}
      <small>Revision {run.baseline.slice(0,12)} · Study {hash.slice(0,12)}{job?' · Job '+job.hash.slice(0,12):''}</small>
    </>}
  </section>;
}

interface Context {
  snapshot:()=>ProjectSnapshot; plan:CharacteristicPlan; result:Result; analyze:AnalyzeCapability;
}
export function JobEvidence({snapshot,plan,result,analyze}:Context) {
  const [loaded,setLoaded]=useState<{data:RecordSet;rows:Row[];job:JobScope}>();
  const [name,choose]=useState('');
  const [error,fail]=useState('');
  useEffect(()=>{
    let live=true;
    const {job,build}=result;
    const setup=job.setups[0];
    const label=[job.material,setup.name,setup.machine?.name].join(' · ');
    void Promise.all([baselineId(snapshot(),plan).then(records),fingerprint([Object.entries(build.inputs).sort(([a],[b])=>a<b?-1:a>b?1:0),job.controller?.sha256])])
      .then(([data,hash])=>{if(live)setLoaded({data,rows:inspectionRows(plan),job:{hash,label}});})
      .catch(e=>{if(live)fail(e.message);});
    return ()=>{live=false;};
  },[plan,result,snapshot]);
  if(!loaded) return <p>{error||'Loading evidence…'}</p>;
  const {data,rows,job}=loaded;
  const runs=data.capabilityRuns?.filter(r=>!eligible(r,data.baseline,rows))??[];
  const selected=runs.find(r=>r.name===name);
  const declared=result.job.manufacturing?.boreCapability;
  const trial=declared?.trials.find(t=>t.declaration.name===declared.selected);
  return <section>
    <h3>Process evidence</h3>
    <p>Declared bore interval · {trial?.lower!=null && trial.upper!=null ?
      trial.lower+' – '+trial.upper+' mm · '+declared?.characteristic:'No selected interval'}</p>
    {runs.length?<label>Qualified study <select value={name} onChange={e=>choose(e.target.value)}>
      <option value="">Choose a study to review…</option>
      {runs.map(r=><option key={r.name} value={r.name}>{r.characteristic} · {r.name}</option>)}
    </select></label>:<p>Save a qualified PMI study in Quality → Capability to cite it here.</p>}
    {selected && <DfmEvidence key={selected.time} run={selected} job={job} rows={rows} data={data} analyze={analyze}
      update={next=>setLoaded({...loaded,data:next})}/>}
  </section>;
}
