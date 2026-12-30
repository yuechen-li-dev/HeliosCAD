import { createPortal } from 'react-dom';
import QuoteWorkspace from '../quote/QuoteWorkspace';
import { emptyLine, sampleRates, type Batch } from '../quote/estimate';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceTitle } from '../app/Workspaces';
import { Aetheris, type ModelSession } from '@aetheris/cad';
import type { ThemeName } from '../app/types';
import { Viewport } from '../viewport/Viewport';
import { saveFile } from '../platform/saveFile';
import type { Preset } from './presets';
import { defaultsFor, packageZip, project, setupZip, type Panel, type Result, type Settings } from './camProject';
import './cam.css';
import { JobEvidence } from '../quality/DfmEvidence';
import { JobReview } from './JobReview';
import StockPlayer, { type StockView } from './StockPlayer';
import { modelBounds } from '../author/agentResults';

const panels: Panel[] = ['Review', 'Part', 'Replay', '3D stock', 'Time', 'Toolpaths', 'Stock', 'Coverage', 'Tools', 'Package'];
const visible = {
  Replay: '#program', Toolpaths: '#motion', Stock: '#stats,#legend,#bands,footer',
  Coverage: '#coverage', Tools: '#job', Time: '#timing',
};

// The same interactive document is used for standalone review and in Helios.
// Only the current section is mounted visibly. No parent access or external resources.
const Review = memo(function Review({ html, panel }: { html: string; panel: keyof typeof visible }) {
  const style = 'main > :not(' + visible[panel] + '){display:none!important}main{padding:16px;max-width:1460px}' +
    'body{background:#eef1ef;font-family:Inter,system-ui,sans-serif}section,article{box-shadow:none}' +
    'button{cursor:pointer}button:focus-visible{outline:2px solid #cb8822}#program canvas{border-radius:3px}' +
    '#program .passes button{min-height:30px}#program h2{font-family:inherit}' +
    '#program{display:flex;flex-direction:column}#stockCheck{order:3}#processCheck{order:4}' +
    '#program .views{margin-bottom:8px}#program output{white-space:normal}' +
    '@media(max-width:600px){main{padding:8px}section{padding:10px!important}}';
  const doc = html.replace('</style>', style + '</style>');
  return <iframe title={'CAM ' + panel} sandbox="allow-scripts" srcDoc={doc} />;
});

function Package({ result, preset }: { result: Result; preset: Preset }) {
  const { job, build } = result;
  const [notice,setNotice] = useState('');
  async function download(kind: 'zip' | 'review') {
    try {
      const name = preset.model + '-OP10-' + (job.controller?.sha256.slice(0, 10) ?? 'unchecked');
      if (kind === 'zip') await saveFile(packageZip(result), name + '-linuxcnc.zip');
      else await saveFile(new Blob([build.reviewHtml], { type: 'text/html' }), name + '-review.html');
      setNotice('Download requested.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Download failed. Try again.'); }
  }
  return <div className="cam-delivery">
    <div>
      <small>OP10 / LinuxCNC</small>
      <h2>{job.canPost ? 'Verified package' : 'Review available'}</h2>
      {job.comparison && <p>Selected island passes · {job.comparison.selected}</p>}
      {job.schedule && <p>{job.schedule.reason ?? `Tool selections · ${job.schedule.originalSelections} → ${job.setups[0].process.toolChanges}`}</p>}
      {job.controller && <p>{job.controller.events.toLocaleString()} events · {job.controller.clockwiseArcs + job.controller.counterclockwiseArcs} arcs · G54 · mm</p>}
      <p>The ZIP contains the program, job, replay receipt, interactive review and locked input files. The HTML review opens offline.</p>
      <button className="cam-primary" disabled={!job.canPost} onClick={() => void download('zip')}>Download package (.zip)</button>
      <button onClick={() => void download('review')}>Save review (.html)</button>
      <p role="status">{notice}</p>
      {job.controller && <><h3>Program SHA-256</h3><code>{job.controller.sha256}</code></>}
      {job.setups[0].process.timing && <p>Programmed feed only · {job.setups[0].process.timing.feedMinutes.toFixed(2)} min.
        Allow separately for rapids, acceleration, spindle transitions, tool changes, setup and inspection.</p>}
      <h3>Before machining</h3>
      <p>These example settings are for software review. Verify the machine units, G54, tool table, starting pose, tool changes and workholding separately. Check part tolerances and finish independently.</p>
    </div>
    {build.program && <section><h3>program.ngc</h3><pre tabIndex={0}>{build.program}</pre></section>}
  </div>;
}

const PartView = memo(function PartView({ model, theme, bundle, setBundle }: {
  model: ModelSession; theme: ThemeName; bundle: string; setBundle: (value: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, NonNullable<typeof model.mesh.annotations>[number][]>();
    for (const annotation of model.mesh.annotations ?? []) {
      const key = annotation.bundle || '';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(annotation);
    }
    return map;
  }, [model]);
  const selected = bundle ? groups.get(bundle.slice(1)) : undefined;
  const [camera, setCamera] = useState(() => ({ view: selected?.[0]?.bundleView?.toLowerCase() || 'iso', revision: 0 }));
  function look(view: string) {
    setCamera(previous => ({ view, revision: previous.revision + 1 }));
  }
  function choose(value: string) {
    setBundle(value);
    const view = value && groups.get(value.slice(1))?.[0]?.bundleView?.toLowerCase();
    look(view || 'iso');
  }
  return <div className="cam-preview">
    <div className="cam-views">
      {groups.size > 0 && <label>PMI bundle
        <select value={bundle} onChange={event => choose(event.target.value)}>
          <option value="">None</option>
          {[...groups].map(([key, records]) => <option key={key} value={'#' + key}>{key || 'Ungrouped'} ({records.length})</option>)}
        </select>
      </label>}
      {['Iso', 'Top', 'Front', 'Right'].map(name =>
        <button key={name} onClick={() => look(name.toLowerCase())}>{name}</button>)}
    </div>
    <div className="cam-part">
      <Viewport model={model} theme={theme} displayMode="edges" selectedEntityId={null} selectedTopologyId={null}
        selectionMode="face" onSelect={() => {}} pmiStyle="markers" pmiAnnotations={selected ?? []}
        viewMode={camera.view === 'iso' ? 'perspective' : 'orthographic'} viewCommand={camera.view + '-' + camera.revision} />
    </div>
    {selected && <ul aria-label="Selected PMI">{selected.map(item =>
      <li key={item.id}><b>{item.name}</b> {item.text}</li>)}</ul>}
  </div>;
});

interface Props {
  preset: Preset;
  snapshot:()=>import('../app/projectSnapshot').ProjectSnapshot;
  analyze:import('../quality/capability').AnalyzeCapability;
  source: string;
  model: ModelSession;
  theme: ThemeName;
  open: boolean;
  initialSettings?: Settings;
  onGenerate(): void;
  onClose(settings: Settings): void;
}
export default function CamWorkspace({ preset, snapshot, analyze, source, model, theme, open, initialSettings, onGenerate, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const defaults: Settings = defaultsFor(preset);
  const [settings,setSettings] = useState(initialSettings ?? defaults);
  const [result,setResult] = useState<Result | null>(null);
  const [saveError,setSaveError] = useState('');
  const [error,setError] = useState('');
  const [panel,setPanel] = useState<Panel>('Replay');
  const [running,setRunning] = useState(false);
  const [elapsed,setElapsed] = useState(0);
  const active = useRef<{ worker?: Aetheris } | null>(null);
  const [bundle, setBundle] = useState('');
  const bookmark = useRef<StockView | null>(null);
  const bounds = useMemo(() => modelBounds(model.mesh), [model]);
  const job = result?.job;
  const [quote, setQuote] = useState<Batch>();
  async function quoteJob() {
    if (!job?.controller || !job.canPost || !job.setups.every(s => s.process.timing)) return;
    const b = job.removal.blank;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    const sha256 = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('');
    const file = preset.target.split('/').at(-1) + '.firmament';
    setQuote({reference:'',rates:sampleRates,items:[{
      source:'Verified CAM · ' + job.controller.sha256.slice(0,10),
      input:{...emptyLine, part:preset.title, quantity:'1', material:'6061-T6'},
      evidence:{file, sha256, plan:{revision:job.controller.sha256, holding:'Bonded pad',
        stockMm:[b.width,b.depth,b.top-b.bottom], setups:job.setups.length,
        tools:tools.map(t=>t.name),
        feedMinutes:job.setups.reduce((sum,s)=>sum+s.process.timing!.feedMinutes,0)}}
    }]});
  }
  const process = job?.setups[0].process;
  const coverage = job?.coverage[0];
  const tools = job?.setups[0].tools.filter(t => process?.passes.some(pass => pass.slot === t.slot)) ?? [];
  const conflicts = tools.filter(t => process?.findings.some(f => f.code === 'cnc-slot' && f.tool === t.name));
  const slotIssue = conflicts.length ? `This machine has ${settings.slots} tool slots. It cannot accommodate ` +
    conflicts.map(t => 'T' + t.slot + ' ' + t.name).join(', ') +
    '. This setup has fixed assignments. Choose a compatible machine or revise the tool plan.' : '';
  // Size is a lower bound only. Verification still decides allowance and placement.
  const undersize = (key: 'width' | 'depth' | 'top', axis: number) => {
    const span = bounds?.sizeMm[axis];
    return span && settings[key] && Number(settings[key]) < span ? span : undefined;
  };
  const shortfall = { width: undersize('width', 0), depth: undersize('depth', 1), top: undersize('top', 2) };
  const tooSmall = Object.values(shortfall).some(Boolean);
  const part = <PartView model={model} theme={theme} bundle={bundle} setBundle={setBundle} />;

  useEffect(() => {
    if (slotIssue || (tooSmall && error)) {
      dialog.current?.querySelector('.cam-field-issue')?.scrollIntoView({ block: 'nearest' });
    }
  }, [slotIssue, tooSmall, error]);

  function cancel() {
    const previous = active.current;
    active.current = null;
    previous?.worker?.terminate();
    setRunning(false);
  }
  useEffect(() => {
    if (!open) return;
    const node = dialog.current!;
    node.showModal();
    return () => {
      node.close();
      const previous = active.current;
      active.current = null;
      previous?.worker?.terminate();
    };
  }, [open]);
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const tick = setInterval(() => setElapsed(Math.floor((performance.now() - start) / 1000)), 1000);
    return () => clearInterval(tick);
  }, [running]);

  function close() { cancel(); onClose(settings); }
  function change(values: Settings) {
    bookmark.current = null;
    setResult(null); setError(''); setSettings(values);
  }
  async function saveSetup() {
    try {
      setSaveError('');
      await saveFile(setupZip(source, settings, preset), preset.model + '-setup-sources.zip');
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Could not save the setup.');
    }
  }
  async function verify() {
    if (active.current) return;
    const token: { worker?: Aetheris } = {};
    active.current = token;
    bookmark.current = null;
    setRunning(true); setElapsed(0); setResult(null); setError('');
    try {
      const inputs = project(source, settings, preset);
      const worker = token.worker = await Aetheris.create({ worker: true });
      if (active.current !== token) return;
      const build = await worker.buildCnc(preset.root, inputs, { post: 'linuxcnc', stockPreview: true });
      if (active.current !== token) return;
      const job: Result['job'] = JSON.parse(build.jobJson);
      setBundle('');
      setResult({ job, build });
      setPanel('Review');
    } catch (e) {
      if (active.current === token) setError(e instanceof Error ? e.message : 'Unable to verify the job. Check the setup and try again.');
    } finally {
      token.worker?.terminate();
      if (active.current === token) { active.current = null; setRunning(false); }
    }
  }
  function field(key: Exclude<keyof Settings, 'coolant' | 'strategy' | 'passOrder'>, label: string, unit = 'mm') {
    const integer = key === 'slots' || key === 'maxRpm';
    const span = key === 'width' || key === 'depth' || key === 'top' ? shortfall[key] : undefined;
    const issue = key === 'slots' ? slotIssue : span
      ? `${label} is ${settings[key]} mm. The part spans ${span} mm. Choose a blank that covers the part and machining allowance.` : '';
    return <div>
      <label>{label}<span><input type="number" required min={integer ? 1 : 0.001} step={integer ? 1 : 'any'}
        aria-invalid={!!issue} aria-describedby={issue ? 'cam-' + key : undefined}
        value={settings[key]} onChange={e => change({ ...settings, [key]: e.target.value })} />
        <small>{unit}</small></span></label>
      {issue && <div className="cam-field-issue"><p id={'cam-' + key}>{issue}</p>
        {span && Number(defaults[key]) >= span && <button type="button" onClick={() => change({ ...settings, [key]: defaults[key] })}>Restore {defaults[key]} mm</button>}
      </div>}
    </div>;
  }

  if (!open) return null;
  return <dialog className="cam-shell" aria-label="CAM workspace" ref={dialog}
    onCancel={e => { e.preventDefault(); close(); }} onKeyDown={e => {
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && e.key === 's') e.preventDefault();
    }}>
    <header>
      <button onClick={close}>← Design</button><WorkspaceTitle area="CAM" mode="+Z milling" part={preset.title}/>
      <div className="cam-state" role="status">{running ? 'Checking job · ' + elapsed + ' s' : job?.canPost ? 'Replay verified' :
        job || error ? 'Setup needs attention' : 'Setup unchecked'}</div>
      {job?.canPost && job.controller && job.setups.every(s=>s.process.timing) &&
        <button disabled={running} onClick={()=>void quoteJob()}>Quote this job</button>}
      {quote && createPortal(<dialog aria-label="Job estimate" className="cam-estimate" ref={el=>{if(el&&!el.open)el.showModal()}}
        onCancel={e=>{e.preventDefault(); if(confirm('Discard this estimate and return to CAM?'))setQuote(undefined);}}>
        <QuoteWorkspace initial={quote} close={()=>setQuote(undefined)}/>
      </dialog>,document.body)}
      {job && <button className="cam-primary" onClick={() => setPanel('Package')}>{job.canPost ? 'Export…' : 'Save review…'}</button>}
    </header>
    <form onSubmit={e => { e.preventDefault(); void verify(); }}>
      <div className="cam-fields">
        <div className="cam-operation"><small>OP10 &nbsp; / &nbsp; +Z</small><h2>Setup</h2><p>6061-T6 aluminum · Bonded pad</p></div>
        <fieldset disabled={running}>
          <legend>Machining plan</legend>
          {preset.id === 'generated' ? <>
            <strong>Generated from this part</strong>
            <p>{preset.proposal.exits} drill {preset.proposal.exits === 1 ? 'exit' : 'exits'} · Pad inset 1 mm<br/>Blank bottom Z {preset.proposal.blank.bottom} mm</p>
            <details><summary>Proposed tools ({preset.proposal.tools.length})</summary>
              {preset.proposal.tools.map(tool => <p key={tool}>{tool}</p>)}
            </details>
            <p>Illustrative tooling and cutting data. Check tolerances and workholding independently.</p>
          </> : <>
            <label>Tool plan<select value={settings.strategy} onChange={e => change({ ...settings, strategy: e.target.value })}>
              <option value="original">Original</option><option value="compare">Compare tools</option>
            </select></label>
            <p>{settings.strategy === 'compare'
              ? `Try Ø12 around the ${preset.island} and keep the fastest verified plan.`
              : `Ø6 rougher and Ø4 finisher around the ${preset.island}.`}</p>
          </>}
          <label>Pass order<select value={settings.passOrder} onChange={e => change({ ...settings, passOrder: e.target.value })}>
            <option value="original">Original</option><option value="group">Fewer changes</option>
          </select></label>
          {settings.passOrder === 'group' && <p>Group passes by tool, then minimize rapid travel. Prerequisites stay in force.</p>}
        </fieldset>
        <fieldset disabled={running}>
          <legend>Stock</legend>
          {field('width','Width X')}{field('depth','Depth Y')}{field('top','Height Z')}
          {field('clearance','Clearance')}
          <p>G54 at the center of the blank’s top face.</p>
        </fieldset>
        <fieldset disabled={running}>
          <legend>Machine limits</legend>
          {field('maxRpm','Max spindle','rpm')}{field('maxFeed','Max feed','mm/min')}{field('slots','Tool slots','')}
          <label>Coolant<select value={settings.coolant} onChange={e => change({ ...settings, coolant: e.target.value })}>
            <option>Flood</option><option>Off</option>
          </select></label>
          <p>ReviewMill · Example settings only</p>
        </fieldset>
        {preset.id === 'generated'
          ? <p><button type="button" disabled={running} onClick={saveSetup}>Save setup sources (.zip)</button></p>
          : <p><button type="button" disabled={running} onClick={onGenerate}>Generate from geometry…</button></p>}
        {saveError && <p role="alert">{saveError}</p>}
        <button type="button" className="cam-reset" disabled={running} onClick={() => change(defaults)}>Reset setup</button>
      </div>
      <div className="cam-run">
        {running ? <button key="cancel" type="button" onClick={cancel}>Cancel verification</button>
          : <button key="verify" type="submit" className="cam-primary">Verify &amp; prepare LinuxCNC</button>}
        <p>Runs locally for software review. No machine connection.</p>
      </div>
    </form>
    <div className="cam-main">
      {result && <nav aria-label="CAM views">{panels.map(name => <button key={name} disabled={name==='3D stock' && !job?.canPost} aria-pressed={panel === name} onClick={() => setPanel(name)}>{name}</button>)}</nav>}
      {(error || !!result?.build.issues.length) && <div className="cam-issues" role="alert">
        <strong>Package blocked</strong>
        {slotIssue && <><p>{slotIssue}</p><button onClick={() => setPanel('Tools')}>View required tools</button></>}
        {tooSmall && <p>Blank too small. Check the highlighted stock dimensions and verify again.</p>}
        {slotIssue || tooSmall ? <details><summary>Technical details</summary>
          <p>{error || result?.build.issues.join('\n')}</p></details> :
          [...new Set(error ? [error] : result!.build.issues)].map(issue => <p key={issue}>{issue}</p>)}
        {!slotIssue && !tooSmall && <p>Adjust the setup and verify again, or return to Design to edit the part.</p>}
      </div>}
      {result ? <>
        {panel !== 'Review' && <div className="cam-checks">
          <span>{coverage?.planned} operations planned</span><span>{process?.passes.length} passes</span>
          {tools.length > 0 && <span>{tools.length} tools · highest slot T{Math.max(...tools.map(t => t.slot))}</span>}
          <span>{process?.toolChanges} tool selections including the first</span>
          {process?.timing && <span>Feed only · {process.timing.feedMinutes.toFixed(2)} min</span>}
          <span>Stock · {job?.verification?.status ?? 'Unchecked'}</span>
          <span>Process · {process?.ready ? 'Checked' : 'Blocked'}</span>
        </div>}
        {panel === 'Toolpaths' && <div className="cam-scope">
          <strong>{preset.features}</strong>
          <button onClick={() => setPanel('Replay')}>See all passes in Replay →</button>
        </div>}
        {panel === 'Review' ? <JobReview evidence={open && model.mesh.characteristicPlan && <JobEvidence snapshot={snapshot}
          plan={model.mesh.characteristicPlan} result={result} analyze={analyze}/>} job={result.job} tools={tools} annotations={model.mesh.annotations ?? []}
          show={setPanel} inspect={name => { setBundle('#' + name); setPanel('Part'); }} /> :
          panel === '3D stock' ? <StockPlayer result={result} bookmark={bookmark}/> : panel === 'Package' ? <Package result={result} preset={preset} /> : panel === 'Part' ?
          part : <Review panel={panel} html={result.build.reviewHtml} />}
      </> : <div className="cam-intro">
        {part}
        <section><small>+Z milling &nbsp; / &nbsp; G54 &nbsp; / &nbsp; mm</small>
          <h2>{running ? 'Verifying the machining plan…' : 'Review the setup'}</h2>
          {running ? <><progress aria-label="Checking machining plan" /><p>Checking operations, comparing stock with the final STEP and replaying the controller program. You can cancel at any time.</p></> :
            <p>Check the stock and machine limits, then verify the job. Review the toolpaths, inspect each pass and download the locked package.</p>}
        </section>
      </div>}
    </div>
  </dialog>;
}
