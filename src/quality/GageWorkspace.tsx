import { useEffect, useMemo, useRef, useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import type { CrossedResult, CrossedStudy } from '@aetheris/cad';
import MeasurementDrop from './MeasurementDrop';
import type { SourceFile } from './measurementFile';
import { saveFile } from '../platform/saveFile';
import { readingError, type RecordSet, type Row } from './inspection';
import { currentReadings, gageMethods, pasteStudy, schedule, siteName, slotKey, storeStudy, studyInput, width,
  type Slot, type Study, type Observation } from './gage';
import GageReport from './GageReport';
import reportCss from './gageReport.css?raw';
import './gage.css';

export type AnalyzeGage = (study: CrossedStudy) => Promise<CrossedResult>;
interface Props {
  rows: Row[]; active?: Row; data: RecordSet; update: (data: RecordSet)=>void;
  analyze: AnalyzeGage; back: ()=>void;
}
type Panel = 'Collect'|'Paste'|'Readings'|'Results';
const blank = (n: number) => Array.from({length:n},(_,i)=>String(i+1));
const split = (s: string) => s.split(',').map(x=>x.trim());
const message = (e: unknown) => e instanceof Error ? e.message : 'Could not save the study.';
const heading = 'Part\tOperator\tTrial\tMeasurement';

function Setup({rows,active,baseline,create,busy}:{rows:Row[];active?:Row;baseline:string;create:(study:Study)=>void;busy:boolean}) {
  const dimensions=rows.filter(r=>r.limits && width(r)>0);
  const [key,choose]=useState((dimensions.find(r=>r===active) ?? dimensions[0])?.key ?? '');
  const row=dimensions.find(r=>r.key===key);
  const [parts,changeParts]=useState(blank(10).join(', '));
  const [operators,changeOperators]=useState('A, B, C');
  const [trials,changeTrials]=useState(2);
  const count=split(parts).length*split(operators).length*trials;
  return <form className="gr-setup" onSubmit={e=>{
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const value=(key:string)=>String(form.get(key) ?? '').trim();
    create({schema:'helios/crossed-gage/1',baseline,name:value('name'),target:row?.key ?? null,
      characteristic:row?siteName(row):value('characteristic'),tolerance:row?width(row):Number(value('width')),
      method:value('method'),gage:value('gage'),details:value('details'),keepInteraction:value('model')==='full',
      seed:crypto.getRandomValues(new Uint32Array(1))[0],parts:split(parts),operators:split(operators),trials,events:[]});
  }}>
    <section><h2>New crossed study</h2>
      <p>Each operator measures every part repeatedly with the same gage. Choose representative parts that span the process range.</p>
      <label>Study name<input name="name" required maxLength={96} placeholder="Bore check · shift A"/></label>
      <label>Characteristic<select aria-label="Characteristic" value={key} onChange={e=>choose(e.target.value)}>
        {dimensions.map(r=><option key={r.key} value={r.key}>{siteName(r)}</option>)}
        <option value="">Independent measurement…</option>
      </select></label>
      {row ? <div className="gr-spec"><b>{width(row)} mm tolerance width</b><br/>{row.limits!.join(' – ')} mm · {row.source} · {row.item.requirement?.provenance ?? row.item.requirement?.source}</div>
        : <><label>Measurement name<input name="characteristic" required maxLength={120}/></label>
          <label>Specification width (mm)<input name="width" type="number" min="0.000000000001" step="any" required/></label>
          <small>Independent of part PMI. Reopen this design to access the study.</small></>}
      <div className="gr-fields"><label>Method<select name="method" aria-label="Method" required defaultValue="">
        <option value="">Choose…</option>{gageMethods.map(m=><option key={m}>{m}</option>)}</select></label>
        <label>Gage ID<input name="gage" required maxLength={96}/></label></div>
      <label>Measurement setup<input name="details" maxLength={300} placeholder="Resolution, fixture and calibration reference"/></label>
    </section>
    <section><h2>Study design</h2>
      <label>Part IDs<input value={parts} onChange={e=>changeParts(e.target.value)} required/></label>
      <label>Operator IDs<input value={operators} onChange={e=>changeOperators(e.target.value)} required/></label>
      <small>Separate IDs with commas. Use 2–100 parts and 2–10 operators.</small>
      <label>Trials per part and operator<input type="number" min={2} max={10} required value={trials||''} onChange={e=>changeTrials(+e.target.value)}/></label>
      <label>Analysis model<select aria-label="Analysis model" name="model"><option value="auto">Pool interaction when p ≥ 0.05</option>
        <option value="full">Always retain interaction</option></select></label>
      <div className="gr-spec"><b>{count} readings</b><br/>Random order within each operator’s trial. Previous measurements stay hidden during collection.</div>
      <button disabled={busy} className="q-primary">Start study</button>
    </section>
  </form>;
}

function Coverage({study:s,entries}:{study:Study;entries:Map<string,Observation>}) {
  return <section className="gr-coverage">
    <h3>Coverage by operator</h3>
    <small>Recorded trials per part · {s.trials} required</small>
    <div className="gr-scroll"><table><thead><tr><th>Operator</th>{s.parts.map(p=><th key={p}>{p}</th>)}</tr></thead>
      <tbody>{s.operators.map(operator=><tr key={operator}><th>{operator}</th>{s.parts.map(part=>{
        const missing=Array.from({length:s.trials},(_,i)=>i+1).filter(trial=>!entries.has(slotKey({part,operator,trial})));
        return <td className={missing.length===0?'gr-done':missing.length<s.trials?'gr-partial':''} key={part}
          title={missing.length?'Missing trial '+missing.join(', '):'Complete'}>{s.trials-missing.length}</td>;
      })}</tr>)}</tbody></table></div>
  </section>;
}

export default function GageWorkspace({data,update,active,rows,analyze,back}:Props) {
  const studies=data.studies ?? [];
  const [name,select]=useState(studies[0]?.name ?? '');
  const study=studies.find(s=>s.name===name);
  const [panel,setPanel]=useState<Panel>('Collect');
  const [operator,setOperator]=useState(study?.operators[0] ?? '');
  const [raw,setRaw]=useState('');
  const [sourceFile,setSourceFile]=useState<SourceFile>();
  const [paste,setPaste]=useState('');
  const [correction,correct]=useState<Observation>();
  const [reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  const [analysis,setAnalysis]=useState<{study:Study; result:CrossedResult}>();
  const report=useRef<HTMLDivElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const entries=useMemo(()=>study?currentReadings(study):new Map<string,Observation>(),[study]);
  const order=useMemo(()=>study?schedule(study):[],[study]);
  const complete=!!study && entries.size===order.length;
  const next=order.find(x=>x.operator===operator && !entries.has(slotKey(x)));
  const selected=correction ?? next;
  const result=analysis?.study===study ? analysis?.result : undefined;
  const dirty=Boolean(raw || paste || reason);
  useEffect(()=>{
    if (!dirty && !busy) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty,busy]);
  const preview=useMemo(()=>{
    if (!study || !paste) return {events:[],error:''};
    try { return {events:pasteStudy(study,paste),error:''}; }
    catch(e) { return {events:[],error:message(e)}; }
  },[study,paste]);
  function clear() { setSourceFile(undefined); setRaw(''); setPaste(''); correct(undefined); setReason(''); fail(''); }
  function leave() { return !busy && (!dirty || confirm('Discard unrecorded measurements?')); }
  async function run(fn:()=>Promise<void>) {
    if(busy) return;
    setBusy(true); fail('');
    try { await fn(); } catch(e) { fail(message(e)); } finally { setBusy(false); }
  }
  async function commit(s:Study,create=false) {
    const saved=await storeStudy(data,s,rows,create);
    update(saved); clear(); select(s.name); setAnalysis(undefined);
    if(create) setOperator(s.operators[0]);
    setPanel('Collect');
    requestAnimationFrame(()=>input.current?.focus());
  }
  function record(slot:Slot) {
    void run(async()=>{
      const error=readingError(raw.trim());
      if(error) throw new Error(error);
      if(correction && !reason.trim()) throw new Error('Explain this correction.');
      const event:Observation={part:slot.part,operator:slot.operator,trial:slot.trial,raw:raw.trim(),time:new Date().toISOString(),reason:reason.trim() || undefined};
      await commit({...study!,events:[...study!.events,event]});
    });
  }
  function changePanel(p:Panel) {
    if (!leave()) return;
    clear(); setPanel(p);
    if (p==='Results' && study && complete && !result) void run(async()=>{
      setAnalysis({study,result:await analyze(studyInput(study))});
    });
  }
  function exportRun(s:Study) {
    void run(async()=>{
      const file='Gage-'+s.name.replace(/[^\w.-]/g,'_');
      if (!result || !report.current) {
        await saveFile(new Blob([JSON.stringify(s,null,2)],{type:'application/json'}),file+'.json');
        return;
      }
      const html='<!doctype html><html lang="en"><meta charset="utf-8"><title>Crossed Gage R&amp;R</title><style>'+reportCss+'</style><body>'+report.current.innerHTML+'</body></html>';
      const tsv=[heading,...Array.from(entries.values(),x=>[x.part,x.operator,x.trial,x.raw].join('\t'))].join('\r\n');
      const bytes=zipSync({'report.html':strToU8(html),'study.json':strToU8(JSON.stringify(s,null,2)),
        'readings.tsv':strToU8(tsv),'anova.json':strToU8(JSON.stringify(result,null,2))});
      await saveFile(new Blob([Uint8Array.from(bytes)],{type:'application/zip'}),file+'.zip');
    });
  }
  const opComplete=study?.operators.filter(op=>order.every(slot=>slot.operator!==op || entries.has(slotKey(slot))));
  return <>
    <header><button className="q-back" disabled={busy} onClick={()=>{if(leave())back();}}>{rows.length?'← First article':'← Quality'}</button>
      <strong>Quality</strong><span>Crossed Gage R&amp;R</span>
      <span className="q-space"/>
      <label>Study<select aria-label="Study" value={name} disabled={busy} onChange={e=>{
        if(!leave())return;
        clear(); select(e.target.value); setOperator(studies.find(s=>s.name===e.target.value)?.operators[0] ?? ''); setPanel('Collect');
      }}><option value="">+ New study</option>{studies.map(s=><option key={s.name}>{s.name}</option>)}</select></label>
      <label className="q-restore">Restore study<input type="file" accept=".json" aria-label="Restore study" disabled={busy} onChange={e=>{
        const file=e.target.files?.[0]; e.target.value='';
        if(file && leave()) void run(async()=>{
          if(file.size>16*1024*1024) throw new Error('Study JSON exceeds 16 MiB.');
          await commit(JSON.parse(await file.text()),true);
        });
      }}/></label>
      {study && <button disabled={busy || dirty} onClick={()=>exportRun(study)}>{result && panel==='Results'?'Download study ZIP':'Save study JSON'}</button>}
    </header>
    {error && <div className="q-error" role="alert">{error}</div>}
    {!study ? <div className="gr-body"><Setup rows={rows} active={active} baseline={data.baseline} busy={busy} create={s=>void run(()=>commit(s,true))}/></div> :
      <><div className="q-context gr-tabs">
        {(['Collect','Paste','Readings','Results'] as const).map(p=><button key={p} disabled={busy || (p==='Results' && !complete)}
          aria-pressed={panel===p} onClick={()=>changePanel(p)}>{p}</button>)}
        <span>{study.characteristic} · {study.method} · {study.gage}</span>
        <b className="q-space">{entries.size} / {order.length} readings</b>
        <progress aria-label="Study coverage" max={order.length} value={entries.size}/>
      </div>
      <div className="gr-body">
        {panel==='Results' && <div ref={report}>{result ? <GageReport study={study} result={result}/> :
          <p role="status">{busy?'Calculating ANOVA…':'Results unavailable. Check the study and retry.'}</p>}</div>}
        {panel==='Collect' && <div className="gr-collect">
          <section>
            {correction ? <h2>Correct a reading</h2> : <>
              <label>Current operator<select aria-label="Current operator" disabled={busy} value={operator}
                onChange={e=>{if(leave()){clear(); setOperator(e.target.value);}}}>
                {study.operators.map(op=><option key={op} value={op}>{op}{opComplete?.includes(op)?' · complete':''}</option>)}
              </select></label>
              <p>{study.details}</p>
            </>}
            {selected ? <form onSubmit={e=>{e.preventDefault();record(selected);}}>
              <div className="gr-spec"><small>{selected.operator} · Trial {selected.trial} of {study.trials}</small>
                <h2>Part {selected.part}</h2>{correction?'Original reading '+correction.raw+' mm':'Measure this part, then enter the observed value.'}</div>
              <label>Measurement (mm)<input ref={input} aria-label="Measurement (mm)" inputMode="decimal" required disabled={busy}
                value={raw} onChange={e=>setRaw(e.target.value)}/></label>
              {correction && <label>Correction reason<input required value={reason} maxLength={300} onChange={e=>setReason(e.target.value)}/></label>}
              <button className="q-primary" disabled={busy}>{correction?'Save correction':'Record and advance'}</button>
            </form> : complete ? <><h2>Study complete</h2><button className="q-primary" disabled={busy} onClick={()=>changePanel('Results')}>Calculate ANOVA</button></> :
              <p>Operator complete. Switch to the next operator to continue.</p>}
            <small>Readings save locally. Download a JSON backup to resume on another device with the matching design.</small>
          </section>
          <Coverage study={study} entries={entries}/>
        </div>}
        {panel==='Paste' && <div className="gr-collect">
          <section><h2>Paste a measurement sheet</h2>
            <p>Use tabs or commas. Include the header, trial numbers starting at 1 and decimal readings in mm. Existing trials are protected.</p>
            <button onClick={()=>void run(async()=>{
              const empty=order.filter(x=>!entries.has(slotKey(x))).map(x=>[x.part,x.operator,x.trial,''].join('\t'));
              await saveFile(new Blob([[heading,...empty].join('\r\n')],{type:'text/tab-separated-values'}),'gage-template.tsv');
            })}>Download remaining trials</button>
            <MeasurementDrop key={study.name} purpose="crossed-gage" subject={study.name} baseline={data.baseline} disabled={busy}
              template={()=>[heading.split('\t'),...order.filter(x=>!entries.has(slotKey(x))).map(x=>[x.part,x.operator,String(x.trial),''])]}
              validate={text=>pasteStudy(study,text)} stage={(text,file)=>{setSourceFile(file);setPaste(text);}}/>
            {sourceFile && <small>{sourceFile.name} · SHA-256 {sourceFile.sha256.slice(0,12)}</small>}
            <textarea aria-label="Study readings" rows={9} value={paste} disabled={busy} placeholder={heading} onChange={e=>{setSourceFile(undefined);setPaste(e.target.value);}}/>
            {preview.error && <p role="alert" className="q-error">{preview.error}</p>}
            <button className="q-primary" disabled={busy || !preview.events.length} onClick={()=>void run(()=>commit({...study,events:[...study.events,...preview.events.map(e=>({...e,sourceFile}))]}))}>
              Import {preview.events.length} readings</button>
          </section>
          <section><h3>Staged readings</h3><p>{study.parts.length} parts · {study.operators.join(', ')} · {study.trials} trials</p>
            {preview.events.length?<p>{order.length-entries.size-preview.events.length} readings still needed after import.</p>:<p>Paste readings or choose a file and select Use these readings to review the trial assignments.</p>}
            {preview.events.slice(0,8).map(x=><p key={slotKey(x)}>{x.operator} · Part {x.part} · Trial {x.trial} → {x.raw} mm</p>)}
          </section>
        </div>}
        {panel==='Readings' && <section className="gr-report"><h2>Reading history</h2>
          <p>Keep this screen away from operators during collection. Corrections preserve the original observation.</p>
          <table><thead><tr>{['Part','Operator','Trial','mm','Recorded (UTC)','Reason',''].map(c=><th key={c}>{c}</th>)}</tr></thead>
            <tbody>{study.events.map((e,i)=><tr key={i}><th>{e.part}</th><td>{e.operator}</td><td>{e.trial}</td><td>{e.raw}</td>
              <td>{e.time}</td><td>{e.reason}{e.sourceFile&&<small title={e.sourceFile.sha256}>{e.sourceFile.name}</small>}</td><td>{e===entries.get(slotKey(e)) ?
                <button onClick={()=>{clear();correct(e);setOperator(e.operator);setPanel('Collect');}}>Correct</button>:'Superseded'}</td></tr>)}</tbody>
          </table></section>}
      </div></>}
  </>;
}
