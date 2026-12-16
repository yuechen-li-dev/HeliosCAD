import { useEffect, useRef, useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import MeasurementDrop from './MeasurementDrop';
import type { SourceFile } from './measurementFile';
import { saveFile } from '../platform/saveFile';
import type { RecordSet, Row } from './inspection';
import { siteName } from './gage';
import { parseReadings, readStudy, saveCapability, type AnalyzeCapability, type Run } from './capability';
import CapabilityReport from './CapabilityReport';
import css from './capability.css?raw';
import { DfmEvidence } from './DfmEvidence';
import './capability.css';

interface Props {
  rows: Row[]; active?: Row; data: RecordSet; update: (data:RecordSet)=>void;
  analyze: AnalyzeCapability; back: ()=>void;
}

export default function CapabilityWorkspace({rows,active,data,update,analyze,back}:Props) {
  const dimensions=rows.filter(r=>r.limits && r.limits[1]>r.limits[0]);
  const [key,choose]=useState((dimensions.find(r=>r===active) ?? dimensions[0])?.key ?? '');
  const row=dimensions.find(r=>r.key===key);
  const [sourceFile,setSourceFile]=useState<SourceFile>();
  const [raw,setRaw]=useState('');
  const [independent,setIndependent]=useState('');
  const [size,setSize]=useState(5);
  const [run,setRun]=useState<Run>();
  const [busy,setBusy]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [error,fail]=useState('');
  const report=useRef<HTMLDivElement>(null);
  const archive=data.capabilityRuns ?? [];
  const saved=archive.find(r=>r.time===run?.time && r.name===run?.name);
  const scroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!dirty && !busy) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty,busy]);
  function display(next?:Run) {
    setRun(next); fail(''); scroll.current?.scrollTo(0,0);
  }
  async function work(action:()=>Promise<void>) {
    if(busy) return;
    setBusy(true); fail('');
    try { await action(); } catch(e) { fail(e instanceof Error?e.message:'Capability analysis failed.'); }
    finally { setBusy(false); }
  }
  function download(r:Run) {
    const html='<!doctype html><html lang="en"><meta charset="utf-8"><title>Process capability</title><style>'+css+'</style><body>'+report.current!.innerHTML+'</body></html>';
    const tsv=['Stream\tMeasurement',...r.study.readings.map(p=>{
      const id=p.stream.replace(/[\t\r\n]/g,' ');
      return (/^[=+@-]/.test(id)?"'":'')+id+'\t'+p.value.toFixed(9);
    })].join('\r\n');
    const zip=zipSync({'report.html':strToU8(html),'study.json':strToU8(JSON.stringify(r,null,2)),'readings.tsv':strToU8(tsv)});
    return saveFile(new Blob([Uint8Array.from(zip)],{type:'application/zip'}),'Capability-'+r.name.replace(/[^\w.-]/g,'_')+'.zip');
  }
  return <>
    <header>
      <button className="q-back" disabled={busy} onClick={()=>{
        if(run) display();
        else if(!dirty || confirm('Discard the unsaved capability study?')) back();
      }}>{run?'← Study setup':'← Quality'}</button>
      <strong>Process capability</strong><span>Normal · mm</span>
      <span className="q-space"/>
      <select aria-label="Archived studies" disabled={busy} value={saved?.name ?? ''} onChange={e=>display(archive.find(r=>r.name===e.target.value))}>
        <option value="">Current draft</option>
        {archive.map(r=><option key={r.name} value={r.name}>{r.name}</option>)}
      </select>
      {run && <>
        <button disabled={busy || !!saved} onClick={()=>void work(async()=>{
          update(await saveCapability(data,run)); setDirty(false);
        })}>{saved?'Saved locally':'Save snapshot'}</button>
        <button className="q-primary" disabled={busy} onClick={()=>void work(()=>download(run))}>Download analysis ZIP</button>
      </>}
      {!run && <button form="cap-form" className="q-primary" disabled={busy}>{busy?'Analyzing…':'Analyze process'}</button>}
    </header>
    {error && <div className="q-error" role="alert">{error}</div>}
    <div ref={scroll} className="cap-body">
      {saved && <DfmEvidence key={saved.time} data={data} update={update} run={saved} analyze={analyze} rows={rows}/>}
      {run && <div ref={report}><CapabilityReport run={run}/></div>}
      <form hidden={!!run} id="cap-form" onChange={e=>{
        setDirty(true);
        // Evidence has to be reviewed again when the data or sampling assumptions change.
        const field=e.target.getAttribute('name') ?? '';
        if(['raw','size','process','lot','characteristic','dimension','sampling','lower','upper','target'].includes(field)) {
          for(const box of e.currentTarget.querySelectorAll<HTMLInputElement>('input[data-review]')) box.checked=false;
          if(field==='dimension') {
            for(const input of e.currentTarget.querySelectorAll<HTMLInputElement>('[name=evidence],[name=resolution]')) input.value='';
          }
        }
      }} onSubmit={e=>{
        e.preventDefault();
        const form=new FormData(e.currentTarget);
        void work(async()=>{
          const input=readStudy(form,data.baseline,row);
          display({...input,sourceFile,result:await analyze(input.study)});
        });
      }}>
        <fieldset disabled={busy} className="cap-grid">
          <div>
            <h2>Process and specification</h2>
            <label>Study name<input required name="name" maxLength={100} placeholder="Bore · line 2 · first shift"/></label>
            <label>Characteristic<select name="dimension" aria-label="Characteristic" value={key} onChange={e=>{if(!raw || confirm('Discard the current readings and change characteristic?')){choose(e.target.value);setSourceFile(undefined);setRaw('');}}}>
              {dimensions.map(r=><option key={r.key} value={r.key}>{siteName(r)}</option>)}
              <option value="">Independent measurement…</option>
            </select></label>
            {!row && <label>Measurement name<input required name="characteristic" maxLength={120} value={independent} onChange={e=>{setIndependent(e.target.value);if(sourceFile){setRaw('');setSourceFile(undefined);}}}/></label>}
            <div className="cap-fields" key={key}>
              <label>LSL (mm)<input type="number" step="any" name="lower" readOnly={!!row} defaultValue={row?.limits?.[0]}/></label>
              <label>Target (mm)<input type="number" step="any" name="target" placeholder="Optional"/></label>
              <label>USL (mm)<input type="number" step="any" name="upper" readOnly={!!row} defaultValue={row?.limits?.[1]}/></label>
            </div>
            <p>{row?'Limits from '+row.source+' · '+(row.item.requirement?.provenance ?? row.item.requirement?.source):'Supply one or both limits. Leave a missing limit blank.'}</p>
            <label>Machine, fixture and tool or cavity<input name="process" required maxLength={160} placeholder="Mill 2 · F04 · T8"/></label>
            <label>Lot / run<input name="lot" required maxLength={100}/></label>
            <h2>Qualification policy</h2>
            <label>Policy and edition<input name="policyName" required defaultValue="Shop example v1" maxLength={120}/></label>
            <div className="cap-fields">
              <label>Minimum index<input name="minimumIndex" required type="number" step="any" min="0.000001" defaultValue="1.33"/></label>
              <label>Minimum count<input name="minimumCount" required type="number" min="25" max="5000" defaultValue="100"/></label>
            </div>
            <label className="cap-check"><input type="checkbox" name="bound"/>Use approximate 95% lower bounds for both indices</label>
            <p>Example settings. Match the customer’s sampling and acceptance rules before review.</p>
          </div>
          <div>
            <h2>Ordered measurements</h2>
            <label>Subgroup size<input type="number" name="size" min="1" max="100" required value={size||''} onChange={e=>setSize(+e.target.value)}/></label>
            {size>1?<label className="cap-check"><input type="checkbox" name="correctBias" defaultChecked/>Correct pooled SD for bias (c₄)</label>:<p>Individuals · moving range of two</p>}
            <MeasurementDrop key={key||independent} purpose="capability" subject={key||independent.trim()} baseline={data.baseline} disabled={busy}
              validate={text=>parseReadings(text,size,'preview')} stage={(text,file)=>{
                setSourceFile(file);setRaw(text);setDirty(true);
                for(const box of scroll.current!.querySelectorAll<HTMLInputElement>('input[data-review]')) box.checked=false;
              }}/>
            {sourceFile && <small>{sourceFile.name} · SHA-256 {sourceFile.sha256.slice(0,12)}</small>}
            <label>Readings (mm)<textarea rows={8} name="raw" value={raw} onChange={e=>{setSourceFile(undefined);setRaw(e.target.value);}} required spellCheck={false} placeholder={'Measurement\n22.009\n22.010\n22.012'}/></label>
            <p>Paste one column or one subgroup per row, separated by tabs or commas. For tagged data include a Stream,Measurement header. Separate different setups before qualification.</p>
            <label>Sampling and subgroup rationale<textarea rows={3} name="sampling" maxLength={600} placeholder="Five consecutive pieces every 30 minutes"/></label>
            <p>Use one continuous run. Split at missing readings, exclusions or changes of setup. Document exclusions in the rationale.</p>
          </div>
          <div>
            <h2>Statistical review</h2>
            <p>You can analyze first and come back to review. Missing evidence keeps qualification on hold.</p>
            <label className="cap-check"><input type="checkbox" data-review name="ordered"/>Time order and subgroup boundaries verified</label>
            <label className="cap-check"><input type="checkbox" data-review name="independent"/>Independent observations supported by sampling</label>
            <label className="cap-check"><input type="checkbox" data-review name="distribution"/>Distribution reviewed for a normal model</label>
            <label>Gage resolution (mm)<input type="number" step="any" min="0" name="resolution"/></label>
            <label>Method and gage review<textarea name="evidence" rows={4} maxLength={600} placeholder="Method, instrument ID and reviewed MSA reference"/></label>
            {data.studies?.some(s=>s.target===key) && <p>Check applicable studies in Gage R&amp;R before citing them. {data.studies.filter(s=>s.target===key).map(s=>s.name+' · '+s.gage).join(', ')}</p>}
            <label>Reviewed by<input name="reviewer" maxLength={100}/></label>
            <p>Requires at least 20 chart points, adequate resolution, no control signals and no out-of-spec readings. Qualification is a statistical screen for this policy.</p>
            <button className="q-primary">Calculate and review</button>
          </div>
        </fieldset>
      </form>
    </div>
  </>;
}
