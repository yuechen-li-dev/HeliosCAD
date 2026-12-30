import { BomButton } from '../bom/Bom';
import { useEffect, useRef, useState } from 'react';
import { StepStream, type PreviewState } from './stepStream';
import { pickPixel } from './pickPixel';
import './stepReview.css';

type Props = { file: File; finish: (action: 'single' | 'close' | 'import') => void };
export default function StepReview({ file, finish }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<StepStream | null>(null);
  const [state, setState] = useState<PreviewState>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [measure, setMeasure] = useState(false);
  const [points, setPoints] = useState<number[][]>([]);
  const [elapsed, setElapsed] = useState(0);
  const down = useRef<[number, number] | null>(null);
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const started = performance.now();
    const timer = setInterval(() => setElapsed(Math.floor((performance.now() - started) / 1000)), 1000);
    let active = true;
    const failed = (message: string) => {
      if (active) {
        active = false;
        clearInterval(timer);
        setError(message);
        loader.dispose();
      }
    };
    const loader = new StepStream(
      canvas.current!,
      (s) => {
        if (active) {
          setState(s);
          if (s.done) clearInterval(timer);
        }
      },
      failed
    );
    stream.current = loader;
    loader
      .start(file)
      .then((assembly) => {
        if (active && !assembly) finishRef.current('single');
      })
      .catch((e) => failed(e instanceof Error ? e.message : String(e)));
    return () => {
      active = false;
      clearInterval(timer);
      loader.dispose();
      node.close();
    };
  }, [file]);

  const parts = state?.parts ?? [];
  const omitted = parts.filter((p) => p.root === null).reduce((n, p) => n + p.copies, 0);
  const selected = parts.find((p) => p.id === state?.selected);
  const completed = parts.filter((p) => p.mesh || p.issue);
  const issues = parts.filter((p) => p.issue);
  const meshes = parts.filter((p) => p.mesh).reduce((n, p) => n + p.copies, 0);
  const filtered = parts.filter(
    (p) => (!issuesOnly || p.issue) && p.name.toLowerCase().includes(query.toLowerCase())
  );
  const loading = parts.filter((p) => p.state === 'loading');
  const current = selected?.state === 'loading' ? selected : loading[0];
  const distance = points.length === 2 ? Math.hypot(...points[0].map((v, i) => v - points[1][i])) : null;
  const caption = error
    ? 'Preview stopped'
    : !state
      ? 'Reading assembly structure…'
      : state.done
        ? issues.length || state.warnings.length
          ? 'Review gaps'
          : 'Solid preview ready'
        : state.paused
          ? current
            ? 'Finishing active parts'
            : 'Paused'
          : state.deferred && !loading.length && state.deferred === parts.length - completed.length
            ? 'View loaded'
            : 'Loading surfaces';

  return (
    <dialog
      ref={dialog}
      className="step-review"
      aria-label="STEP inspection"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        finish('close');
      }}
    >
      <header>
        <strong>STEP inspection</strong>
        <span>{file.name}</span>
        {state?.bom && <BomButton bill={state.bom} file={file.name} warnings={state.warnings}
          locate={(id, definition) => { setMeasure(false); setPoints([]); stream.current?.select(definition, id); }} />}
        <small>{(file.size / 1048576).toFixed(1)} MiB · Read only</small>
        <button
          title="Start a separate editable import. Assembly size and geometry checks apply."
          onClick={() => finish('import')}
        >
          Import for editing…
        </button>
        <button autoFocus onClick={() => finish('close')}>
          Close
        </button>
      </header>
      <section>
        <aside>
          <div className="step-load" role="status">
            <strong>{caption}</strong>
            <small>{elapsed}s</small>
            <progress max={parts.length || 1} value={state ? completed.length : undefined} />
            {state && (
              <span>
                {meshes} of {state.copies - omitted} solids shaded · {completed.length}/{parts.length} parts
                processed
              </span>
            )}
            {current && (
              <small title={current.name}>
                Loading {current.name}
                {loading.length > 1 ? ' + ' + (loading.length - 1) + ' more' : ''}
              </small>
            )}
            {!!state?.deferred && !error && (
              <>
                <small className="step-deferred">
                  {state.deferred} parts deferred ·{' '}
                  {state.isolated ? 'Show all or select another part.' : 'Orbit or select a part to load it.'}
                </small>
                <button onClick={() => stream.current?.loadAll()}>Load all parts</button>
              </>
            )}
            {state && !state.done && (!state.deferred || current || state.paused) && !error && (
              <button onClick={() => stream.current?.pause()}>{state.paused ? 'Resume' : 'Pause'}</button>
            )}
          </div>
          {error && <p role="alert">{error}</p>}
          {state?.warnings.map((w, i) => {
            const count = w.match(/^(\d+) surface model/);
            return (
              <p key={i} title={w}>
                {count
                  ? count[1] +
                    ' surface-only model' +
                    (count[1] === '1' ? '' : 's') +
                    ' omitted. This view loads solids only.'
                  : w}
              </p>
            );
          })}
          {omitted > 0 && <p>{omitted} placements have no solid. See Gaps for details.</p>}
          {state && (
            <>
              <input
                type="search"
                aria-label="Find part"
                placeholder="Find a part"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="step-filters">
                <button aria-pressed={!issuesOnly} onClick={() => setIssuesOnly(false)}>
                  All {parts.length}
                </button>
                <button aria-pressed={issuesOnly} onClick={() => setIssuesOnly(true)}>
                  Gaps {issues.length}
                </button>
              </div>
              <div className="step-list">
                {filtered.map((p) => (
                  <button
                    key={p.id}
                    title={p.name + ' · ' + p.state}
                    data-status={p.state}
                    aria-pressed={selected === p}
                    onClick={() => {
                      setMeasure(false);
                      setPoints([]);
                      stream.current?.mark([]);
                      stream.current?.select(p.id);
                    }}
                  >
                    <i />
                    {p.name}
                    <small>×{p.copies}</small>
                  </button>
                ))}
                {!filtered.length && <small>No matching parts</small>}
              </div>
            </>
          )}
        </aside>
        <div className="step-stage">
          <canvas
            ref={canvas}
            aria-label="STEP assembly"
            onPointerDown={(e) => {
              down.current = [e.clientX, e.clientY];
            }}
            onClick={(e) => {
              if (!down.current || Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) > 4)
                return;
              const host = stream.current!;
              const hit = host.pick(
                pickPixel(e, null, e.currentTarget.getBoundingClientRect(), host.camera),
                measure
              );
              if (measure) {
                if (hit) {
                  const next = points.length === 1 ? [points[0], hit.worldPosition] : [hit.worldPosition];
                  setPoints(next);
                  host.mark(next);
                }
                return;
              }
              host.select(hit?.definitionId, hit?.occurrenceId);
            }}
          />
          {!state && !error && (
            <div className="step-wait">
              <strong>Indexing STEP</strong>
              <span>Finding parts and their placements locally. You can close this view at any time.</span>
            </div>
          )}
          {state && (
            <div className="step-tools">
              <button onClick={() => stream.current?.fit()}>Fit</button>
              <button
                disabled={!state.isolated && !selected?.mesh && !selected?.lines.length}
                aria-pressed={state.isolated}
                onClick={() => {
                  setPoints([]);
                  stream.current?.mark([]);
                  stream.current?.isolate();
                }}
              >
                {state.isolated ? 'Show all' : 'Isolate part'}
              </button>
              <button
                aria-pressed={measure}
                disabled={!meshes || (state.isolated && !selected?.mesh)}
                onClick={() => {
                  setMeasure(!measure);
                  setPoints([]);
                  stream.current?.mark([]);
                }}
              >
                Measure
              </button>
            </div>
          )}
          {measure ? (
            <div className="step-card">
              {distance !== null
                ? '≈ ' + distance.toFixed(3) + ' mm · Mesh distance'
                : points.length
                  ? 'Pick a second shaded surface'
                  : 'Pick two points on shaded surfaces'}
              <small>Approximate only · Outlines cannot be measured</small>
            </div>
          ) : (
            selected && (
              <div className="step-card">
                <strong>{selected.name}</strong>
                <small>
                  {selected.copies} {selected.copies === 1 ? 'instance' : 'instances'} ·{' '}
                  {selected.state === 'waiting'
                    ? state?.paused
                      ? 'Resume to load next'
                      : 'Next in queue'
                    : selected.state}
                  {selected.root ? ' · STEP #' + selected.root : ''}
                </small>
                {selected.issue && <p>{selected.issue}</p>}
              </div>
            )
          )}
        </div>
      </section>
      <footer>
        Drag to orbit · Shift-drag to pan · Scroll to zoom{' '}
        <span>
          {state?.done
            ? 'Inspection only · Assembly fits and collisions unchecked'
            : 'Blue outlines are approximate · Select a part to prioritize it'}
        </span>
      </footer>
    </dialog>
  );
}
