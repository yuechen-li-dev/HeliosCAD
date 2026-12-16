import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ModelSession } from '@aetheris/cad';
import type { CadRuntime } from '../sdk/CadRuntime';
import { humanName, limitError, sliderRange, templateChange, templateGroups, type Groups, type Values } from './templateInputs';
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
  onApply(change: Change): void;
  onPending(pending: boolean): void;
  onPreview(model: ModelSession | null): void;
}

export function TemplateDimensions({ groups, runtime, source, name, root, documents, revision,
  disabled, onApply, onPending, onPreview }: Props) {
  const [values, setValues] = useState<Values>({});
  const change = useMemo(() => templateChange(source, groups, values), [source, groups, values]);
  const candidate = change && !('error' in change) ? change.next : null;
  const [limits, setLimits] = useState<Groups>(groups);
  const [result, setResult] = useState<{ source: string; error?: string } | null>(null);
  const current = result?.source === candidate ? result : null;
  const error = change && 'error' in change ? change.error : current?.error;
  const session = useRef<ModelSession | null>(null);
  const queue = useRef(Promise.resolve());
  const epoch = useRef(0);
  const nextSample = useRef(0);
  const dirty = !!change;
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
    if (!candidate) { epoch.current++; show(null); setLimits(groups); return; }
    const generation = epoch.current;
    let active = true;
    const text = candidate;
    function refuse(message: string) {
      if (!active) return;
      show(null);
      setResult({ source: text, error: message });
    }
    // Sample throughout a drag, even when pointer events never pause. Only one
    // compile runs at a time. A completed frame can be displayed while dragging,
    // but only the latest checked source can be applied. Cancel expires all frames.
    async function check() {
      if (!active) return;
      const projected = templateGroups(await runtime.outline(text, name, String(revision)));
      if (epoch.current !== generation) return;
      const byKey = new Map(projected.flatMap(g => g.inputs).map(f => [f.key, f]));
      const next = groups.map(g => ({ ...g, inputs: g.inputs.map(f => byKey.get(f.key) ?? f) }));
      if (active) setLimits(next);
      const issue = next.flatMap(g => g.inputs)
        .map(field => limitError(field, Number(values[field.key] ?? field.value))).find(Boolean);
      const files = { ...documents, [name]: text };
      const preview = await runtime.preview(files[root], root, revision, files);
      const failure = preview.diagnostics.find(d => d.severity === 'error');
      if (generation !== epoch.current || failure || !preview.model) {
        if (preview.model) await preview.model.dispose();
        refuse(issue ?? failure?.message ?? 'This combination could not be built. Change a dimension or cancel.');
        return;
      }
      show(preview.model);
      if (active) setResult({ source: text });
    }
    const timer = setTimeout(() => {
      nextSample.current = performance.now() + 100;
      queue.current = queue.current.then(check).catch(e => refuse(e instanceof Error ? e.message : String(e)));
    }, Math.max(0, nextSample.current - performance.now()));
    return () => { active = false; clearTimeout(timer); };
  }, [candidate, documents, groups, name, onPreview, revision, root, runtime, values]);

  const reset = () => setValues({});
  const apply = () => {
    if (!disabled && current && !error && change && !('error' in change)) {
      reset();
      onApply(change);
    }
  };
  return <section className="template-dimensions" aria-label="Template dimensions"
    onKeyDown={e => { if (e.key === 'Escape' && dirty) { e.stopPropagation(); reset(); } }}>
    <div className="dimension-groups">
      {limits.map(group => <section key={group.id} aria-label={group.name}>
        <header><h2>{group.name}</h2><span>{group.template} template</span></header>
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
          </div>;
        })}
      </section>)}
    </div>
    <footer>
      {error ? <p role="alert">{error}</p> : <p role="status">{!dirty ? 'Adjust a dimension to preview the change.'
        : current ? 'Preview ready. Apply to update the design.' : 'Checking dimensions…'}</p>}
      <div><button disabled={disabled || !current || !!error} onClick={apply}>Apply dimensions</button>
        <button disabled={!dirty} onClick={reset}>Cancel</button></div>
    </footer>
  </section>;
}
