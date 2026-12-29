import type { TemplatePreset } from '@aetheris/cad';
import type { CadRuntime } from '../sdk/CadRuntime';
import { templateGroups, type Groups } from './templateInputs';

type Binding = { id: string; path: string; selector: string; independent: boolean };
export type Selections = Record<string, Binding | undefined>;

// Two parameters can share a selector even when their paths differ. Conversely,
// one record can own several distinct selections from the same table.
export const linkKey = (p: TemplatePreset) => JSON.stringify([p.owner, p.selectorSpan.start, p.selectorSpan.length]);
export const consumers = (groups: Groups, p: TemplatePreset) => groups.flatMap(g =>
  g.presets.filter(other => linkKey(other) === linkKey(p)).map(other => ({ name: g.name, path: other.path, id: g.id })));

export function sourceChange(source: string, next: string) {
  let start = 0, suffix = 0;
  const size = Math.min(source.length, next.length);
  while (start < size && source[start] === next[start]) ++start;
  while (suffix < size - start && source[source.length - suffix - 1] === next[next.length - suffix - 1]) ++suffix;
  return { start, length: source.length - suffix - start, before: source.slice(start, source.length - suffix),
    replacement: next.slice(start, next.length - suffix), next };
}

export async function projectConfiguration(runtime: CadRuntime, text: string, name: string, revision: string, selections: Selections) {
  // Numeric edits can move spans. Resolve each operation against the immediately
  // preceding outline, including any new owners introduced by an independent edit.
  let projected = templateGroups(await runtime.outline(text, name, revision));
  for (const selection of Object.values(selections)) {
    if (!selection) continue;
    const { id, path, selector, independent } = selection;
    const preset = projected.find(group => group.id === id)?.presets.find(p => p.path === path);
    if (!preset?.editable) throw new Error('This selection is no longer editable. Cancel and check its Static declaration.');
    const edit = await runtime.edit(text, [{ kind: independent ? 'setInstancePreset' : 'setTablePreset',
      node: independent ? id : preset.owner, field: path, value: selector, span: preset.selectorSpan }], name, revision);
    text = edit.text;
    projected = templateGroups(await runtime.outline(text, name, revision));
  }
  return { text, projected };
}
