import type { PresetReplayResult, ReferenceChange } from '@aetheris/cad';
import { humanName, type Groups } from './templateInputs';
import { consumers, linkKey, type Selections } from './templatePresets';

type Props = {
  groups: Groups; group: Groups[number]; current: Groups[number]; disabled: boolean;
  selections: Selections; onChange: (selections: Selections) => void;
};

export function TemplatePresets({ groups, group, current, disabled, selections, onChange }: Props) {
  return group.presets.map(preset => {
    const key = linkKey(preset);
    const links = consumers(groups, preset);
    const choice = selections[key];
    const applies = choice && (!choice.independent || (choice.id === group.id && choice.path === preset.path));
    const original = preset.options[preset.row].selector;
    const selected = applies ? choice.selector : original;
    const shared = links.length > 1;
    const independent = shared && (choice?.independent ?? true);
    const update = (selector: string, local: boolean) => onChange({ ...selections,
      [key]: selector === original ? undefined : { id: group.id, path: preset.path, selector, independent: local } });
    const fields = current.values.filter(v => v.path.startsWith(preset.path + '.') && !v.path.slice(preset.path.length + 1).includes('.'));
    return <div className="template-preset" key={preset.path}>
      <label>{humanName(preset.path)} <small>{preset.rowType} · {preset.table}</small>
        <select aria-label={preset.path + ' preset'} value={selected} disabled={disabled || !preset.editable || (choice && !applies)}
          onChange={e => update(e.target.value, independent)}>
          {preset.options.map(o => <option key={o.selector} value={o.selector}>{o.selector}</option>)}
        </select>
      </label>
      {!preset.editable && <p>Calculated from {preset.selectorText}. Edit its expression in Source.</p>}
      {shared && <div className="template-scope">
        <span>Shared by {links.map(l => l.name + (l.path === preset.path ? '' : ' · ' + l.path)).join(', ')}</span>
        {!choice && <small>Choose a row, then keep it local or update every linked instance.</small>}
        {choice && applies && (choice.id === group.id && choice.path === preset.path) &&
          <div role="group" aria-label="Apply preset to">
            <button disabled={disabled} aria-pressed={independent} onClick={() => update(selected, true)}>Only {group.name}</button>
            <button disabled={disabled} aria-pressed={!independent} onClick={() => update(selected, false)}>All {links.length} linked</button>
          </div>}
        {choice && !applies && <small>Apply or cancel the other selection to edit this row.</small>}
      </div>}
      <dl>{fields.map(v => {
        const before = group.values.find(b => b.path === v.path)?.text;
        return <div key={v.path} title={v.path + ' · ' + v.type + ' · ' + v.origin}>
          <dt>{humanName(v.path.slice(preset.path.length + 1))}</dt>
          <dd>{before && before !== v.text ? <><s>{before}</s> <strong>{v.text}</strong></> : v.text}</dd>
        </div>;
      })}</dl>
    </div>;
  });
}

function referenceLabel(r: ReferenceChange) {
  const from = r.before?.valueMm, to = r.after?.valueMm;
  const oldIds = r.before?.faces.join(', '), newIds = r.after?.faces.join(', ');
  const name = r.kind === 'Face' ? r.name.split('/').at(-1) : r.name;
  return <li title={r.name} key={JSON.stringify([r.kind, r.scope, r.name])}>
    <b>{r.kind} · {r.status}</b> {r.scope === 'part' ? '' : r.scope + ' · '}{name}
    {from != null && to != null && from !== to && <strong> · {r.kind === 'Contact' ? 'Gap ' : ''}{from} → {to} mm</strong>}
    {oldIds && newIds && oldIds !== newIds && <span> · Face {oldIds} → {newIds}</span>}
    {r.status === 'Retargeted' && <div>{r.before?.target} → {r.after?.target}</div>}
    {r.status !== 'Missing' && r.advice && <div>{r.advice}</div>}
  </li>;
}

export function PresetImpact({ result }: { result: PresetReplayResult }) {
  const safe = result.references.filter(r => r.status === 'Preserved' || r.status === 'Added');
  const broken = result.references.filter(r => r.status !== 'Preserved' && r.status !== 'Added');
  const kinds = [...new Set(safe.map(r => r.kind))];
  return <div className="preset-impact" aria-label="Preset impact" role="region">
    <strong>{result.success ? 'References checked' : 'Review required · original model shown'}</strong>
    {broken.some(r => r.status === 'Missing') && <p>These targets disappear. Keep the original row or revise the dependent selections in Source.</p>}
    {broken.length > 0 && <ul>{broken.map(referenceLabel)}</ul>}
    {result.diagnostics.map((d, i) => <p key={i} title={d.code}>{d.revision === 'before' ? 'Original' : 'Preview'} · {d.message}</p>)}
    {safe.length > 0 && <details><summary>Preserved or added · {kinds.map(k => k + ' ' + safe.filter(r => r.kind === k).length).join(' · ')}</summary>
      <ul>{safe.map(referenceLabel)}</ul></details>}
  </div>;
}
