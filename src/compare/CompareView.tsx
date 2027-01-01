import { useEffect, useMemo, useRef, useState } from 'react';
import type { RevisionChange, RevisionComparison } from '@aetheris/cad';
import { CompareStage, type Layout } from './compareStage';
import { compareRevisions, grouped, sourceHunks, type Revision, type Side } from './revisions';
import { readTheme } from '../themes/useTheme';
import './compare.css';

const isStepFile = (name: string) => /\.(step|stp)$/i.test(name);

export default function CompareView({ before: firstBefore, after: firstAfter, onClose }: { before?: Revision; after?: Revision; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const beforeCanvas = useRef<HTMLCanvasElement>(null), afterCanvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<CompareStage | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [sides, setSides] = useState<{ before?: Revision; after?: Revision }>({ before: firstBefore, after: firstAfter });
  const [report, setReport] = useState<RevisionComparison>();
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [viewError, setViewError] = useState('');
  const [chosen, setChosen] = useState<string>();
  const [layout, setLayout] = useState<Layout>('split');
  const [tab, setTab] = useState<'part' | 'source'>('part');
  const [copied, setCopied] = useState(false);

  useEffect(() => { const node = dialog.current!; node.showModal(); return () => node.close(); }, []);

  useEffect(() => {
    setReport(undefined); setError(''); setViewError(''); setChosen(undefined); setTab('part'); setCopied(false);
    if (!sides.before || !sides.after) return;
    const abort = new AbortController();
    setProgress('Starting');
    compareRevisions(sides.before, sides.after, text => { if (!abort.signal.aborted) setProgress(text); }, abort.signal)
      .then(found => { if (!abort.signal.aborted) { setReport(found); setProgress(''); } })
      .catch(e => { if (!abort.signal.aborted) { setError(e instanceof Error ? e.message : String(e)); setProgress(''); } });
    return () => abort.abort();
  }, [sides]);

  useEffect(() => {
    if (!report) return;
    const abort = new AbortController();
    CompareStage.create({ before: beforeCanvas.current!, after: afterCanvas.current! }, report, message => { if (!abort.signal.aborted) setViewError(message); }, abort.signal, readTheme())
      .then(made => { if (abort.signal.aborted) made.dispose(); else { stage.current = made; made.show(report.changes.find(c => c.id === current.current), layoutNow.current); } })
      .catch(e => { if (!abort.signal.aborted) setViewError(e instanceof Error ? e.message : String(e)); });
    return () => { abort.abort(); stage.current?.dispose(); stage.current = null; };
  }, [report]);

  const current = useRef(chosen); current.current = chosen;
  const layoutNow = useRef(layout); layoutNow.current = layout;
  const ordered = useMemo(() => report ? grouped(report.changes).flatMap(g => g.changes) : [], [report]);
  const at = ordered.findIndex(c => c.id === chosen);
  useEffect(() => { if (report) stage.current?.show(report.changes.find(c => c.id === chosen), layout); }, [report, chosen, layout]);

  const hunks = useMemo(() => sides.before?.project && sides.after?.project ? sourceHunks(sides.before.project, sides.after.project) : undefined, [sides]);

  function choose(change: RevisionChange | undefined) {
    setChosen(change?.id);
    if (!change) return;
    setTab('part');
    requestAnimationFrame(() => { stage.current?.focus(); list.current?.querySelector(`[data-change="${change.id}"]`)?.scrollIntoView({ block: 'nearest' }); });
  }
  const step = (by: 1 | -1) => { if (ordered.length) choose(ordered[at < 0 ? (by > 0 ? 0 : ordered.length - 1) : (at + by + ordered.length) % ordered.length]); };
  function pick(side: Side, file?: File) {
    if (!file) return;
    if (!isStepFile(file.name)) { setError(`${file.name} is not a STEP file. Choose a .step or .stp file.`); return; }
    setSides(now => ({ ...now, [side]: { name: file.name, file } }));
  }
  const chooser = (side: Side) => <label className={`compare-side ${side}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); pick(side, e.dataTransfer.files[0]); }}>
    <span>{side === 'before' ? 'Before' : 'After'}</span>
    <strong title={sides[side]?.name}>{sides[side]?.name ?? 'Choose a STEP file'}</strong>
    <input type="file" accept=".step,.stp" aria-label={side === 'before' ? 'Older part' : 'Newer part'} onChange={e => { pick(side, e.target.files?.[0]); e.target.value = ''; }} />
  </label>;

  return <dialog ref={dialog} className="compare" aria-label="Compare revisions"
    onCancel={e => { e.preventDefault(); onClose(); }}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.key === 'F7') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    }}>
    <header>
      {chooser('before')}
      <button title="Swap before and after" aria-label="Swap before and after" disabled={!sides.before && !sides.after} onClick={() => setSides({ before: sides.after, after: sides.before })}>⇄</button>
      {chooser('after')}
      <div className="compare-steps" role="group" aria-label="Changes">
        <button aria-label="Previous change" title="Previous change · Shift+F7" disabled={!ordered.length} onClick={() => step(-1)}>↑</button>
        <button aria-label="Next change" title="Next change · F7" disabled={!ordered.length} onClick={() => step(1)}>↓</button>
        <span role="status">{report ? report.same ? 'No changes' : at < 0 ? `${ordered.length} ${ordered.length === 1 ? 'change' : 'changes'}` : `${at + 1} of ${ordered.length}` : ''}</span>
      </div>
      <button autoFocus onClick={onClose}>Close</button>
    </header>
    {report ? <section>
      <aside ref={list}>
        {hunks && <div className="compare-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'part'} onClick={() => setTab('part')}>Part <small>{ordered.length}</small></button>
          <button role="tab" aria-selected={tab === 'source'} onClick={() => setTab('source')}>Source <small>{hunks.length}</small></button>
        </div>}
        {tab === 'part' ? <>
          {report.same && <p>The two parts have the same geometry and state the same requirements.</p>}
          {grouped(report.changes).map(group => <div key={group.title}>
            <h2>{group.title}</h2>
            {group.changes.map(change => <button key={change.id} className="compare-change" data-change={change.id} data-kind={change.kind} aria-pressed={change.id === chosen} onClick={() => choose(change)}>
              <b>{change.feature}</b><span>{change.summary}</span>
              {change.before && <code className="before"><i aria-label="Before">−</i>{change.before}</code>}
              {change.after && <code className="after"><i aria-label="After">+</i>{change.after}</code>}
            </button>)}
          </div>)}
          <footer>
            <p>{report.unchangedFaces} faces unchanged{report.retrimmedFaces > 0 && `, ${report.retrimmedFaces} cut differently by a neighbour`}.{report.unchangedRequirements > 0 && ` ${report.unchangedRequirements} requirements unchanged.`}</p>
            {report.notes.map(note => <p key={note}>{note}</p>)}
            <button onClick={() => void navigator.clipboard.writeText(report.patch).then(() => setCopied(true), () => setError('The browser did not allow copying.'))}>{copied ? 'Copied' : 'Copy as text'}</button>
            {error && <p role="alert">{error}</p>}
          </footer>
        </> : <div className="compare-source">
          {!hunks?.length && <p>The source is the same.</p>}
          {hunks?.map((hunk, i) => <div key={i}>
            {(i === 0 || hunks[i - 1].document !== hunk.document) && <h2>{hunk.document}</h2>}
            <pre>{hunk.lines.map((line, k) => <span key={k} className={line.sign === '-' ? 'before' : line.sign === '+' ? 'after' : ''}><i>{line.after ?? line.before}</i>{line.sign} {line.text}{'\n'}</span>)}</pre>
          </div>)}
        </div>}
      </aside>
      <div className="compare-stage" data-layout={layout}>
        {(['before', 'after'] as const).map(side => <figure key={side} className={side}>
          <canvas ref={side === 'before' ? beforeCanvas : afterCanvas} aria-label={side === 'before' ? 'Part before' : 'Part after'} />
          <figcaption>{layout === 'overlay' ? 'After, with what was removed in red' : side === 'before' ? 'Before' : 'After'}</figcaption>
        </figure>)}
        <div className="compare-tools">
          <button onClick={() => stage.current?.fit()}>Fit</button>
          <button aria-pressed={layout === 'split'} onClick={() => setLayout('split')}>Side by side</button>
          <button aria-pressed={layout === 'overlay'} onClick={() => setLayout('overlay')}>Overlay</button>
        </div>
        {viewError && <p role="alert" className="compare-view-error">The 3D views are not available: {viewError} The list of changes is complete.</p>}
      </div>
    </section> : <div className="compare-empty">
      {progress ? <><strong role="status">{progress}</strong><p>A dense part can take a minute. Nothing leaves this browser.</p></>
        : error ? <><strong>These parts could not be compared</strong><p role="alert">{error}</p></>
          : <><strong>Choose two revisions of a part</strong><p>Helios lists the holes, faces, datums and tolerances that changed. A file that another system only rewrote shows no changes.</p></>}
    </div>}
  </dialog>;
}
