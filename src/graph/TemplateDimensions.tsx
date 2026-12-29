import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ModelSession, PresetReplayResult } from '@aetheris/cad';
import type { CadRuntime } from '../sdk/CadRuntime';
import { humanName, limitError, sliderRange, templateChange, templateGroups, type Groups, type Values } from './templateInputs';
import shop from '../../../Aetheris/fixtures/Canonical/CNC/shop.firmament?raw';
import { projectConfiguration, sourceChange, type Selections } from './templatePresets';
import { TemplatePresets, PresetImpact } from './PresetControls';
import './templateDimensions.css';

type Change = Exclude<ReturnType<typeof templateChange>, null | { error: string }>;
interface Props {
  groups: Groups;
  runtime: CadRuntime;
  source: string;
  name: string;
  root: string;
  documents: Readonly<Record<string, string>>;
  revision: number;
  disabled: boolean;
  onApply(change: Change, nodeId: string): void;
  onPending(pending: boolean): void;
  onPreview(model: ModelSession | null): void;
}

export function TemplateDimensions({ groups, runtime, source, name, root, documents, revision,
  disabled, onApply, onPending, onPreview }: Props) {
  const [values, setValues] = useState<Values>({});
  const change = useMemo(() => templateChange(source, groups, values), [source, groups, values]);
  const [selections, setSelections] = useState<Selections>({});
  const [cam, setCam] = useState('');
  const [limits, setLimits] = useState<Groups>(groups);
  const selected = Object.values(selections).find(s => s !== undefined);
  const scopes = [...new Set(groups.filter(g => g.presets.length).map(g => g.scope))];
  const request = useMemo(() => ({ change, selections, cam, documents, revision, source, name, root }),
    [change, selections, cam, documents, revision, source, name, root]);
  const [result, setResult] = useState<{ request: typeof request; change?: Change; error?: string; impact?: PresetReplayResult } | null>(null);
  const current = result?.request === request ? result : null;
  const error = change && 'error' in change ? change.error : current?.error;
  const session = useRef<ModelSession | null>(null);
  const queue = useRef(Promise.resolve());
  const epoch = useRef(0);
  const nextSample = useRef(0);
  const dirty = !!change || !!selected;
  useLayoutEffect(() => {
    onPending(dirty);
    return () => onPending(false);
  }, [dirty, onPending]);

  useEffect(() => () => {
    epoch.current++;
    if (session.current) {
      void session.current.dispose().catch(() => undefined);
      session.current = null;
      onPreview(null);
    }
  }, [onPreview]);

  useEffect(() => {
    function show(model: ModelSession | null) {
      const old = session.current;
      session.current = model;
      if (old !== model) onPreview(model);
      if (old) void old.dispose().catch(() => undefined);
    }
    setResult(null);
    if (!dirty || (change && 'error' in change)) { epoch.current++; show(null); setLimits(groups); return; }
    const generation = epoch.current;
    let active = true;
    let impact: PresetReplayResult | undefined;
    const initial = change?.next ?? source;
    function refuse(message: string) {
      if (!active) return;
      show(null);
      setResult({ request, error: message, impact });
    }
    // Keep sampling during slider drags. Never show a superseded preset or
    // authorize Apply from an older source, scope, or machining check.
    async function check() {
      if (!active) return;
      if (selected && root !== name) return refuse('Open the design root to compare preset references.');
      const { text, projected } = await projectConfiguration(runtime, initial, name, String(revision), selections);
      if (epoch.current !== generation || (!active && selected)) return;
      const next = groups.map(g => projected.find(p => p.id === g.id) ?? g);
      if (active) setLimits(next);
      const issue = next.flatMap(g => g.inputs)
        .map(field => limitError(field, Number(values[field.key] ?? field.value))).find(Boolean)
        ?? next.flatMap(g => g.issues)[0]?.message;
      if (issue) return refuse(issue);
      if (selected) {
        impact = await runtime.presetReplay(source, text, { sourceName: name,
          ...(cam ? { camScope: cam, shopSource: documents['shop.firmament'] ?? shop } : {}) });
        if (!active) return;
        if (!impact.success) return refuse('This preset needs review. Check the affected references or choose a different row.');
      }
      const files = { ...documents, [name]: text };
      const preview = await runtime.preview(files[root], root, revision, files);
      const failure = preview.diagnostics.find(d => d.severity === 'error');
      if (generation !== epoch.current || (!active && selected) || failure || !preview.model) {
        if (preview.model) await preview.model.dispose();
        refuse(failure?.message ?? 'This combination could not be built. Change a dimension or cancel.');
        return;
      }
      show(preview.model);
      if (active) setResult({ request, change: sourceChange(source, text), impact });
    }
    const timer = setTimeout(() => {
      nextSample.current = performance.now() + 100;
      queue.current = queue.current.then(check).catch(e => refuse(e instanceof Error ? e.message : String(e)));
    }, Math.max(0, nextSample.current - performance.now()));
    return () => { active = false; clearTimeout(timer); };
  }, [request, change, dirty, selected, selections, cam, source, documents, groups, name, onPreview, revision, root, runtime, values]);

  const reset = () => { setValues({}); setSelections({}); };
  const apply = () => {
    if (!disabled && current?.change && !error) {
      reset();
      onApply(current.change, selected?.id ?? groups.find(g => g.inputs.some(i => i.key in values))?.id ?? groups[0].id);
    }
  };
  return <section className="template-dimensions" aria-label="Template dimensions"
    onKeyDown={e => { if (e.key === 'Escape' && dirty) { e.stopPropagation(); reset(); } }}>
    <div className="dimension-groups">
      {scopes.length > 0 && <div className="preset-checks">
        <label>Machining checks
          <select aria-label="Machining checks" value={cam} disabled={disabled} onChange={e => setCam(e.target.value)}>
            <option value="">Skip CAM</option>
            {scopes.map(scope => <option key={scope} value={scope}>Check {scope}</option>)}
          </select>
        </label>
        {cam && <small>Preset changes replan {cam} using {documents['shop.firmament'] ? 'shop.firmament' : 'the example shop'}.</small>}
      </div>}
      {current?.impact && <PresetImpact result={current.impact} />}
      {limits.map((group, index) => <section key={group.id} aria-label={group.name}>
        <header><h2>{group.name}</h2><span>{group.template} template</span></header>
        <TemplatePresets groups={groups} group={groups[index]} current={group} disabled={disabled}
          selections={selections} onChange={setSelections} />
        {group.inputs.map(field => {
          const range = sliderRange(field);
          const value = values[field.key] ?? String(field.value);
          const update = (v: string) => setValues(previous => ({ ...previous, [field.key]: v }));
          const label = humanName(field.name);
          const invalid = !!current?.error && !!limitError(field, Number(value));
          return <div className="template-dimension" key={field.key}>
            <label><span>{label}</span>
              <span className="dimension-value"><input aria-label={label} type="number" step={field.type === 'Int' ? 1 : 'any'}
                min={field.minimum?.value} max={field.maximum?.value}
                disabled={disabled} aria-invalid={invalid} value={value} onChange={e => update(e.target.value)} />
                {field.unit && <small>{field.unit}</small>}</span>
            </label>
            {range && <input type="range" aria-label={label + ' slider'} aria-valuetext={value + ' ' + field.unit}
              {...range} disabled={disabled} value={value || range.min} onChange={e => update(e.target.value)} />}
            <div className="dimension-range">
              <span title={field.minimum?.requirement}>{field.minimum && (field.minimum.exclusive ? '> ' : range ? '' : '≥ ') + field.minimum.value}</span>
              <span title={field.maximum?.requirement}>{field.maximum && (field.maximum.exclusive ? '< ' : range ? '' : '≤ ') + field.maximum.value}</span>
            </div>
            <small>{[...new Set([field.minimum?.requirement, field.maximum?.requirement].filter(Boolean))].join(' · ')}</small>
          </div>;
        })}
      </section>)}
    </div>
    <footer>
      {error ? <p role="alert">{error}</p> : <p role="status">{!dirty ? (scopes.length ? 'Choose a preset to check its effect before applying.' : 'Adjust a dimension to preview the change.')
        : current ? 'Preview ready. Apply to update the design.' : selected ? 'Checking references…' : 'Checking dimensions…'}</p>}
      <div><button disabled={disabled || !current || !!error} onClick={apply}>Apply dimensions</button>
        <button disabled={!dirty} onClick={reset}>Cancel</button></div>
    </footer>
  </section>;
}
