import { useEffect, useMemo, useState } from 'react';
import { buildState, outline, setParam, type PartdownBuild } from './partdown';
import './partdown.css';

const text = {
  current: 'The STEP file was exported from this source.',
  changed: 'This source has changed since its STEP file was exported. The project will not build until you export it again.',
  unbuilt: 'This part has no exported STEP file and face names in the project yet.',
};

/** A Partdown part's parameters, and whether the project's STEP file still belongs to its source. */
export function PartdownPanel({ file, source, documents, disabled, onChange, onAdd }: {
  file: string; source: string; documents: Readonly<Record<string, string>>; disabled?: boolean; onChange(source: string): void; onAdd(): void;
}) {
  const [build, setBuild] = useState<PartdownBuild | null>(null);
  useEffect(() => {
    let current = true;
    void buildState(file, { ...documents, [file]: source }).then(state => { if (current) setBuild(state); });
    return () => { current = false; };
  }, [file, source, documents]);
  const params = useMemo(() => outline(source).params, [source]);
  return <section className="partdown-panel" aria-label="Partdown part">
    {build && <p role="status" data-state={build.state}>{build.family && build.state === 'current' ? 'Every size in the project was exported from this source.' : text[build.state]}</p>}
    {build && build.state !== 'current' && <p>
      ShapeKit builds this part, and Helios does not contain it. Ask Claude to run <code>aetheris-partdown {build.family ? 'build' : `export ${file}`}</code>{build.family && ' on the project'} with its ShapeKit, then{' '}
      <button type="button" disabled={disabled} onClick={onAdd}>add the files</button> it writes.
    </p>}
    {params.length > 0 && <div className="partdown-params">{params.map(param => {
      const built = build?.faceNames?.parameters[param.name]?.value;
      return <label key={param.name} title={param.name}><span>{param.label || param.name}</span>
        {param.value === null ? <output>{param.text}{param.unit && ` ${param.unit}`}</output> : <Value key={`${param.name}:${param.text}`} text={param.text} min={param.min} max={param.max} disabled={disabled}
          onCommit={value => { const next = setParam(source, param.name, value); if (next === null) return false; if (value !== param.value) onChange(next); return true; }} />}
        <small>{param.min !== null ? `${param.min} to ${param.max}${param.unit && ` ${param.unit}`}` : param.unit}{built !== undefined && param.base !== null && built !== param.base && ` · exported at ${built}${param.unit && (param.kind === 'angle' ? ' deg' : ' mm')}`}</small>
      </label>;
    })}</div>}
  </section>;
}

function Value({ text, min, max, disabled, onCommit }: { text: string; min: number | null; max: number | null; disabled?: boolean; onCommit(value: number): boolean }) {
  const [draft, setDraft] = useState(text), [refused, setRefused] = useState(false);
  const commit = () => setRefused(draft.trim() === '' || !onCommit(Number(draft)));
  return <input inputMode="decimal" value={draft} disabled={disabled} aria-invalid={refused} title={refused ? `Enter a number${min === null ? '' : ` from ${min} to ${max}`}.` : undefined}
    onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') commit(); }} />;
}
