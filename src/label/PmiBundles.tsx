import { useState } from 'react';
import type { LanguageEditOperation, LanguageOutline, PmiDisplayAnnotation } from '@aetheris/cad';
import { labelOperations, targetItems, type LabelRecordEntry } from './actions';

interface Props {
  outline: LanguageOutline;
  records: readonly LabelRecordEntry[];
  imported: readonly PmiDisplayAnnotation[];
  bundles: readonly LabelRecordEntry[];
  disabled: string | null;
  onApply(operations: readonly LanguageEditOperation[], label: string): Promise<string | null>;
}

const identifier = /^[A-Za-z_]\w*$/;
function members(bundle: LabelRecordEntry) {
  return targetItems(bundle.fields.records?.replace(';', ''));
}

export function PmiBundles({ outline, records, imported, bundles, disabled, onApply }: Props) {
  const [draft, setDraft] = useState<{ bundle?: LabelRecordEntry; name: string; view: string; selected: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const choices = [...records, ...imported.filter(a => identifier.test(a.name) && imported.filter(b => b.name === a.name).length === 1)];
  if (!choices.length && !bundles.length) return null;
  const start = (bundle?: LabelRecordEntry) => {
    setError(null);
    setDraft({ bundle, name: bundle?.name ?? '', view: bundle?.fields.view?.replace(';', '').trim().toUpperCase() ?? '',
      selected: bundle ? members(bundle) : [] });
  };
  const owners = new Map(bundles.flatMap(b => members(b).map(name => [name, b] as const)));
  const problem = draft && (!identifier.test(draft.name) ? 'Use a name without spaces, such as Mounting.'
    : bundles.some(b => b.name === draft.name && b.nodeId !== draft.bundle?.nodeId) ? 'Choose a unique bundle name.'
    : !draft.selected.length ? 'Select at least one requirement.' : null);
  async function apply(remove: boolean) {
    if (!draft) return;
    const { bundle, name, view, selected } = draft;
    const source = 'Bundle ' + name + ' {\n    records: [' + selected.join(', ') + ']' +
      (view ? '\n    view: ' + view[0] + view.slice(1).toLowerCase() : '') + '\n}';
    const operations: LanguageEditOperation[] = bundle
      ? [remove ? { kind: 'removeDeclaration', node: bundle.nodeId } : { kind: 'replaceDeclaration', node: bundle.nodeId, source }]
      : labelOperations(outline, [source]);
    const failure = await onApply(operations, (remove ? 'Ungrouped ' : 'Saved PMI bundle ') + name);
    setError(failure);
    if (!failure) setDraft(null);
  }
  return <div className="label-group label-bundles">
    <header><h3>Drawing bundles</h3>
      <button type="button" disabled={!!disabled || !!draft} onClick={() => start()}>New bundle</button></header>
    {bundles.map(b => <button key={b.nodeId} type="button" className="label-record" disabled={!!draft || !!disabled}
      aria-label={'Edit bundle ' + b.name} onClick={() => start(b)}>
      <b>{b.name}</b><span>{b.fields.view || 'Automatic'}</span><small>{members(b).length} {members(b).length === 1 ? 'record' : 'records'}</small>
    </button>)}
    {draft && <form aria-label="PMI bundle" onSubmit={e => { e.preventDefault(); if (!problem && !disabled) void apply(false); }}>
      <label>Name<input aria-label="Bundle name" value={draft.name} placeholder="Mounting"
        onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>Drawing view<select value={draft.view} onChange={e => setDraft({ ...draft, view: e.target.value })}>
        <option value="">Automatic by feature</option>
        {['Top', 'Front', 'Right'].map(v => <option key={v} value={v.toUpperCase()}>{v}</option>)}
      </select></label>
      <small>Each bundle gets its own drawing sheet. Automatic can split it across views.</small>
      <div className="bundle-members">{choices.map(({ name, kind }) => {
        const owner = owners.get(name);
        const taken = owner && owner.nodeId !== draft.bundle?.nodeId;
        return <label key={name}>
          <input type="checkbox" aria-label={name} checked={draft.selected.includes(name)} disabled={taken} onChange={e =>
            setDraft({ ...draft, selected: e.target.checked ? [...draft.selected, name] : draft.selected.filter(n => n !== name) })} />
          {name}<small>{taken ? 'In ' + owner.name : kind}</small>
        </label>;
      })}</div>
      {problem && <small>{problem}</small>}
      {error && <div role="alert">{error}</div>}
      <footer>
        <button type="submit" disabled={!!problem || !!disabled}>Save bundle</button>
        <button type="button" onClick={() => setDraft(null)}>Cancel</button>
        {draft.bundle && <button type="button" disabled={!!disabled} title="Remove this grouping and keep its requirements"
          onClick={() => void apply(true)}>Ungroup</button>}
      </footer>
    </form>}
  </div>;
}
