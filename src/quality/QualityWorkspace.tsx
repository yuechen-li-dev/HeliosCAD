import { WorkspaceTitle } from '../app/Workspaces';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CharacteristicPlan, ModelSession } from '@aetheris/cad';
import type { ThemeName } from '../app/types';
import type { ProjectSnapshot } from '../app/projectSnapshot';
import { Viewport } from '../viewport/Viewport';
import MeasurementDrop from './MeasurementDrop';
import type { SourceFile } from './measurementFile';
import { saveFile } from '../platform/saveFile';
import { baselineId, current, inspectionRows, lane, methods, outside, pasteGrid, requirement, stage, status, summary, validateReading, worksheet,
  type Article, type Reading, type RecordSet, type Row } from './inspection';
import { archive, digest, fileLimit, records, report, restore, save } from './records';
import GageWorkspace, { type AnalyzeGage } from './GageWorkspace';
import CapabilityWorkspace from './CapabilityWorkspace';
import type { AnalyzeCapability } from './capability';
import './quality.css';

interface Props {
  model: ModelSession; theme: ThemeName; project: ProjectSnapshot; part: string;
  onClose(): void; onLabel(): void; analyze: AnalyzeGage; capability: AnalyzeCapability;
}
const message = (e: unknown) => e instanceof Error ? e.message : 'Inspection storage unavailable.';
const emptyPlan: CharacteristicPlan = { schema: 'aetheris/characteristics/1', items: [] };
const blank = { raw: '', comment: '', file: null as File | null };

export default function QualityWorkspace(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const plan = props.model.mesh.characteristicPlan;
  useEffect(() => {
    const root = dialog.current!;
    root.showModal();
    return () => root.close();
  }, []);
  return <dialog ref={dialog} aria-label="Quality" className="quality" onKeyDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); dialog.current?.querySelector<HTMLButtonElement>('.q-back')?.click(); }}>
    <Inspection {...props} plan={plan?.schema === 'aetheris/characteristics/1' ? plan : emptyPlan} />
  </dialog>;
}

function Inspection({ model, theme, project, part, onClose, onLabel, plan, analyze, capability }: Props & { plan: CharacteristicPlan }) {
  const [tool,setTool] = useState<'gage'|'capability'>();
  const [data,setData] = useState<RecordSet>();
  const [rows,setRows] = useState<Row[]>([]);
  const [key,select] = useState('');
  const [serial,setSerial] = useState('');
  const [reference,setReference] = useState('');
  const [creating,setCreating] = useState(false);
  const [operator,setOperator] = useState('');
  const [method,setMethod] = useState('');
  const [instrument,setInstrument] = useState('');
  const [bundle,filter] = useState('');
  const [state,show] = useState('');
  const [error,fail] = useState('');
  const [notice,notify] = useState('');
  const [busy,setBusy] = useState(false);
  const [draft,setDraft] = useState(blank);
  const [paste,setPaste] = useState<string | null>(null);
  const [sourceFile,setSourceFile]=useState<SourceFile>();
  const [format,setFormat] = useState<'TSV'|'CSV'>('TSV');
  const [view,look] = useState('iso-0');
  const [face,setFace] = useState<number>();
  const [focus,setFocus] = useState(false);
  const entry = useRef<HTMLDivElement>(null);
  const [overlay,toggle] = useState(false);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const evidence = useRef<HTMLInputElement>(null);
  const article = creating ? undefined : data?.articles.find(x=>x.serial===serial);
  const active = rows.find(r => r.key === key);
  const latest = useMemo(() => current(article?.readings ?? []), [article]);
  const pending = !!(draft.raw || draft.comment || draft.file || paste);
  const discard = () => !busy && (!pending || window.confirm('Discard the unrecorded reading or paste?'));

  useEffect(() => {
    let live = true;
    void baselineId(project,plan).then(records).then(result => {
      if (!live) return;
      const list = inspectionRows(plan);
      setRows(list);
      select((list.find(r => r.limits) ?? list[0])?.key ?? '');
      setData(result); setSerial(result.articles[0]?.serial ?? '');
      setCreating(!result.articles.length);
    }).catch(e => { if (live) fail(message(e)); });
    return () => { live = false; };
  }, [project,plan]);
  useEffect(() => {
    if (focus) {
      selectedButton.current?.scrollIntoView({block:'nearest'});
      entry.current?.scrollTo(0,0);
      setFocus(false);
    }
  },[focus]);
  useEffect(() => {
    if (!pending && !busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload',warn);
    return () => window.removeEventListener('beforeunload',warn);
  },[pending,busy]);

  function clear() {
    setSourceFile(undefined); setDraft(blank); setPaste(null); fail(''); notify('');
    if (evidence.current) evidence.current.value = '';
  }
  function pick(row: Row, picked?: number) {
    if (row.key !== key && !discard()) return;
    if (row.key !== key) clear();
    setFace(picked); select(row.key); setFocus(true);
    if (picked != null) { filter(''); show(''); }
  }
  function changeFilter(nextBundle: string, nextState: string) {
    if (!discard()) return;
    clear(); filter(nextBundle); show(nextState); setFace(undefined);
    const next = rows.find(r => matches(r,nextBundle,nextState));
    select(next?.key ?? '');
  }
  function matches(row: Row, group: string, flag: string) {
    return (!group || (row.item.bundle || 'Ungrouped') === group) && (!flag || summary(row, latest.get(row.key)) === flag);
  }
  function switchArticle(id: string) {
    if (!discard()) return;
    clear(); setSerial(id); setCreating(!id); setReference(''); show('');
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    fail(''); notify(''); setBusy(true);
    try { await work(); } catch (e) { fail(message(e)); } finally { setBusy(false); }
  }
  async function commit(next: Article, create: boolean) {
    const result = await save(data!, next, create);
    clear(); setData(result); setSerial(next.serial); setCreating(false); show('');
  }
  const back = <button className="q-back" disabled={busy} onClick={() => { if (discard()) onClose(); }}>← Design</button>;
  if (!data) return <section className="q-empty">{back}<p role="status">{error || 'Checking this revision…'}</p></section>;

  const shared = { data, rows, active, update:setData, back:()=>setTool(undefined) };
  if (tool === 'gage') return <GageWorkspace {...shared} analyze={analyze}/>;
  if (tool === 'capability') return <CapabilityWorkspace {...shared} analyze={capability}/>;
  function openTool(next:'gage'|'capability') {
    if(discard()){ clear(); setTool(next); }
  }
  const tools = <>
    <button disabled={busy} onClick={()=>openTool('gage')}>Gage R&amp;R</button>
    <button disabled={busy} onClick={()=>openTool('capability')}>Capability</button>
  </>;

  if (!rows.length) return <section className="q-empty"><h2>Quality</h2>
    <p>No inspection requirements were published for this build. Use Label to add dimensions with tolerances, datums or notes, or start an independent study.</p>
    {back} <button className="q-primary" onClick={onLabel}>Open Label</button> {tools}
  </section>;

  const staged = (() => {
    if (!active || paste === null) return { values: [], issue: '' };
    try { return { values: stage(rows,active,paste,format), issue: '' }; }
    catch (e) { return { values: [], issue: paste ? message(e) : '' }; }
  })();
  const batch = active && paste === null ? [{row:active,raw:draft.raw.trim()}] : staged.values;
  const previous = (r: Row) => latest.get(r.key)?.get(lane(operator,method));
  const corrections = batch.filter(({row}) => previous(row)).length;
  const record = async () => {
    if (!article || !batch.length) return;
    const files = { ...article.files };
    let file: Reading['file'];
    if (draft.file) {
      if (draft.file.size === 0 || draft.file.size > fileLimit) throw new Error('Choose a nonempty evidence file up to 16 MiB.');
      const bytes = new Uint8Array(await draft.file.arrayBuffer());
      const hash = await digest(bytes);
      files[hash] = bytes; file = { name: draft.file.name, hash };
      if (Object.values(files).reduce((n,b)=>n+b.length,0) > fileLimit) throw new Error('Evidence exceeds 16 MiB for this article. Record a controlled document reference instead.');
    }
    const time = new Date().toISOString();
    const added = batch.map(({row,raw}) => {
      const reading = { key:row.key, raw, comment:draft.comment.trim(), operator:operator.trim(), method, instrument:instrument.trim(), time, file, sourceFile:paste!==null?sourceFile:undefined };
      validateReading(row,reading,previous(row));
      return reading;
    });
    await commit({...article, files, readings:[...article.readings,...added]},false);
    notify(`Recorded ${added.length} for ${operator.trim()} · ${method}`);
  };
  const load = async (file: File) => {
    if (file.size > 34*1024*1024) throw new Error('Choose a quality package under 34 MiB.');
    await commit(await restore(new Uint8Array(await file.arrayBuffer()),data.baseline,plan,rows),true);
    notify('Article restored');
  };
  const saveReport = async (zip: boolean) => {
    if (!article) return;
    const name = ('FAI-'+part+'-'+article.serial).replace(/[^\w.-]/g,'_');
    const blob = zip ? await archive(plan,rows,article,part,data.baseline)
      : new Blob([report(rows,article,part,data.baseline).html],{ type:'text/html' });
    await saveFile(blob, name + (zip ? '.quality.zip' : '.html'));
  };
  const flags = rows.map(r => summary(r,latest.get(r.key)));
  const visible = rows.filter(r => matches(r,bundle,state));
  const occurrenceId = model.mesh.occurrences[0]?.id;
  const faces = active?.faces ?? [];
  const selected = active && latest.get(active.key);
  const history = article?.readings.filter(r=>r.key===key) ?? [];
  const site = active && (active.target || active.item.name);
  return <>
    <header>{back}<WorkspaceTitle area="Quality" mode="First article" part={part}/>
      {tools}
      <small title={data.baseline}>Revision {data.baseline.slice(0,10)}</small>
      <span className="q-space" />
      <label className="q-restore">Restore package<input type="file" accept=".zip" aria-label="Restore package" disabled={busy}
        onChange={e => { const file=e.target.files?.[0]; e.target.value=''; if(file && discard()) void run(()=>load(file)); }} /></label>
      <button disabled={!article || busy || pending} onClick={()=>void run(()=>saveReport(false))}>Report</button>
      <button className="q-primary" disabled={!article || busy || pending} onClick={()=>void run(()=>saveReport(true))}>Download package</button>
    </header>
    <div className="q-context">
      <label>Article<select aria-label="Article" value={creating?'':serial} onChange={e=>switchArticle(e.target.value)} disabled={busy}>
        {data.articles.map(a=><option key={a.serial}>{a.serial}</option>)}<option value="">+ New article</option></select></label>
      {creating ? <form onSubmit={e=>{e.preventDefault(); void run(()=>commit({serial:serial.trim(),reference:reference.trim(),readings:[],files:{}},true));}}>
        <label>Serial<input required maxLength={96} value={serial} onChange={e=>setSerial(e.target.value)} /></label>
        <label>Drawing / order<input maxLength={150} value={reference} onChange={e=>setReference(e.target.value)} /></label>
        <button disabled={busy || !serial.trim()} className="q-primary">Start inspection</button></form>
        : <><label>Operator<input value={operator} maxLength={80} placeholder="Name or ID" onChange={e=>setOperator(e.target.value)} /></label>
        <label>Method<select aria-label="Method" value={method} onChange={e=>{setMethod(e.target.value);setInstrument('');}}>
          <option value="">Select method</option>{methods.map(m=><option key={m}>{m}</option>)}</select></label>
        <label>Gage / setup<input value={instrument} maxLength={120} placeholder="Gage ID" onChange={e=>setInstrument(e.target.value)}/></label></>}
      <small role="status" className="q-space">{busy?'Working…':notice || (article?['Saved locally',article.reference].filter(Boolean).join(' · '):'Stored separately from Design')}</small>
    </div>
    {error && <div role="alert" className="q-error">{error}</div>}
    <div className="q-main">
      <section className="q-list">
        <div className="q-controls">
          <label>PMI bundle<select aria-label="PMI bundle" value={bundle} onChange={e=>changeFilter(e.target.value,state)}>
            <option value="">All bundles</option>{Array.from(new Set(rows.map(r=>r.item.bundle || 'Ungrouped'))).map(b=><option key={b}>{b}</option>)}</select></label>
          <label>Results<select value={state} onChange={e=>changeFilter(bundle,e.target.value)}>
            <option value="">All results</option>{['Missing','In limits','Outside','Review'].map(flag=><option key={flag}>{flag}</option>)}</select></label>
          <small className="q-space">{plan.items.length} requirements · {rows.length} sites<br/>{flags.filter(s=>s==='Missing').length} missing · {flags.filter(s=>s==='Outside').length} outside · {flags.filter(s=>s==='Review').length} review</small>
        </div>
        <div className="q-scroll">
          <table aria-label="First article measurements"><thead><tr><th>#</th><th>Characteristic / site</th><th>Requirement · mm</th><th>Latest by operator / method</th></tr></thead>
          <tbody>{visible.map(row=>{
            const results = Array.from(latest.get(row.key)?.values() ?? []);
            return <tr key={row.key} aria-selected={row===active} onClick={()=>pick(row)}>
              <td>{rows.indexOf(row)+1}</td>
              <td><button ref={row===active?selectedButton:undefined} aria-pressed={row===active}>{row.item.name}<small>{row.target}</small></button></td>
              <td>{requirement(row)}<small>{row.item.kind} · {row.source}</small></td>
              <td>{results.length ? results.map(r=><div key={lane(r.operator,r.method)} className={outside(row,r)?'q-bad':''}>
                {r.raw} {status(row,r)}<small>{r.operator} · {r.method}</small></div>):<small>Missing</small>}</td>
            </tr>;
          })}</tbody></table>
          {!visible.length && <p>No matching requirements. Change the filters to see more.</p>}
        </div>
        <footer>Shop review only · Confirm coverage against the drawing. Download a package before clearing browser data.</footer>
      </section>
      <section className="q-detail">
        <nav>{['Iso','Top','Front','Right'].map(name=><button key={name} onClick={()=>look(name.toLowerCase()+'-'+Date.now())}>{name}</button>)}
          <label><input type="checkbox" checked={overlay} onChange={e=>toggle(e.target.checked)} /> Callout</label></nav>
        <div className="q-view" data-faces={faces.join(',')}>
          <Viewport model={model} theme={theme} displayMode="edges" selectionMode="face"
            selectedEntityId={null} selectedTopologyId={faces.length?'face:'+faces[0]:null} selectedOccurrenceId={occurrenceId}
            extraSelections={faces.slice(1).map(id=>({occurrenceId,topologyId:'face:'+id}))}
            pmiAnnotations={overlay ? model.mesh.annotations?.filter(a=>a.name===active?.item.name) ?? [] : []}
            onSelect={(_,id)=>{
              const target = Number(id?.replace('face:',''));
              const hit = rows.find(r=>r.faces.includes(target));
              if (hit) pick(hit,target); else notify('No inspection item on this face.');
            }}
            viewMode={view.startsWith('iso')?'perspective':'orthographic'} viewCommand={view}/>
        </div>
        <div className="q-entry" ref={entry}>
          {face != null && <label>On this face<select value={key} onChange={e=>pick(rows.find(r=>r.key===e.target.value)!,face)}>
            {rows.filter(r=>r.faces.includes(face)).map(r=><option key={r.key} value={r.key}>{r.item.name} · {r.target}</option>)}</select></label>}
          {active && <>
            <h2>{active.item.name} <span>{site}</span></h2>
            <p>{requirement(active)} · {active.item.requirement?.provenance || active.item.requirement?.source || active.source}
              {active.item.suggestedMethod && ' · Suggested '+active.item.suggestedMethod}</p>
            {active.review && <p className="q-bad">{active.review}</p>}
            {!article ? <p>Enter a serial and start an inspection to record readings.</p> :
              <form onSubmit={e=>{e.preventDefault();void run(record);}}>
                {active.limits && (paste === null ? <div className="q-inline">
                  <label>Reading (mm)<input aria-label="Reading (mm)" inputMode="decimal" value={draft.raw} onChange={e=>setDraft({...draft,raw:e.target.value})}
                    onPaste={e=>{const text=e.clipboardData.getData('text/plain');if(/[\t\n]/.test(text)){e.preventDefault(); setPaste(text);}}}/></label>
                  <button type="button" onClick={()=>setPaste(draft.raw)} title="Paste readings or import a measurement file">Paste readings…</button>
                </div> : <div className="q-paste">
                  <div className="q-inline"><label>Format<select value={format} onChange={e=>{setSourceFile(undefined);setFormat(e.target.value as 'TSV'|'CSV');}}><option>TSV</option><option>CSV</option></select></label>
                  <button type="button" onClick={()=>{setSourceFile(undefined);setPaste(null);}}>Cancel paste</button></div>
                  <p>Paste mm values starting here, one site per line. For named columns, start the header with Target. For any combination of dimensions, fill the template and paste it with its header. Blank readings in the template are skipped.</p>
                  <button type="button" onClick={()=>void run(()=>saveFile(new Blob([worksheet(rows)],{type:'text/tab-separated-values'}),'measurements.tsv'))}>Download readings template</button>
                  <MeasurementDrop key={JSON.stringify([article!.serial,active.key])} purpose="first-article" subject={article!.serial} baseline={data.baseline} disabled={busy}
                    template={()=>worksheet(rows).split('\r\n').map(line=>line.split('\t'))}
                    validate={text=>stage(rows,active,text,'TSV')}
                    stage={(text,file)=>{setFormat('TSV');setSourceFile(file);setPaste(text);}}/>
                  {sourceFile && <small>{sourceFile.name} · SHA-256 {sourceFile.sha256.slice(0,12)}</small>}
                  <textarea autoFocus aria-label="Paste readings" value={paste} rows={4} onChange={e=>{setSourceFile(undefined);setPaste(e.target.value);}} />
                  <small>Rows · {pasteGrid(rows,active).map(g=>g[0]?.target).join(', ')}<br/>
                  Columns · {pasteGrid(rows,active)[0]?.map(r=>r?.item.name).join(', ')}</small>
                  {staged.issue && <p className="q-bad">{staged.issue}</p>}
                  {staged.values.map(({row,raw})=><div key={row.key} className={row.limits && (+raw < row.limits[0] || +raw > row.limits[1])?'q-bad':''}>
                    {row.target} · {row.item.name} → {raw} mm {row.limits && (+raw < row.limits[0] || +raw > row.limits[1]) && ' · Outside limits'}</div>)}
                </div>)}
                {corrections>0 && <p>{corrections === 1 ? 'One prior result' : corrections + ' prior results'} for this operator and method. Explain any correction below.</p>}
                <label>{corrections?'Correction reason':'Evidence / comment'}<input maxLength={600} value={draft.comment} placeholder="Report ID, exception or observation" onChange={e=>setDraft({...draft,comment:e.target.value})} /></label>
                <div className="q-inline"><label className="q-file">Attach evidence<input type="file" ref={evidence} onChange={e=>setDraft({...draft,file:e.target.files?.[0] ?? null})} /></label>
                  <button className="q-primary" disabled={busy || !batch.length}>{paste!==null?'Record '+batch.length+' readings':active.limits?'Record reading':'Record evidence'}</button>
                </div>
              </form>}
            {!!history.length && <div className="q-history"><b>Reading history</b>{history.slice().reverse().map((r,index)=>
              <p key={index} className={outside(active,r)?'q-bad':''}>{r.operator} · {r.method} {r.instrument} · {r.raw && r.raw+' mm'} {status(active,r)}
                {selected?.get(lane(r.operator,r.method))!==r && ' · Superseded'}
                {outside(active,r) && active.limits && ' · '+Number((Math.max(active.limits[0]-Number(r.raw),Number(r.raw)-active.limits[1])*1000).toFixed(6))+' µm outside'}
                <small>{r.time} {r.comment}</small>
                {r.sourceFile && <small>{r.sourceFile.name} · SHA-256 {r.sourceFile.sha256.slice(0,12)}</small>}
                {r.file && <button onClick={()=>void run(()=>saveFile(new Blob([Uint8Array.from(article!.files[r.file!.hash])]),r.file!.name.replace(/[^\w.-]/g,'_')))}>{r.file.name}</button>}
              </p>)}</div>}
          </>}
        </div>
      </section>
    </div>
  </>;
}
