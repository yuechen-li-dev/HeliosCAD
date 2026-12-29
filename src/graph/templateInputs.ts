import type { LanguageOutline, TemplateInput } from '@aetheris/cad';

export function templateGroups(outline: LanguageOutline | null) {
  const nodes = new Map(outline?.nodes.map(node => [node.id, node]));
  function scope(id: string) {
    const path = [];
    for (let n = nodes.get(id); n?.occurrence; n = n.parentId ? nodes.get(n.parentId) : undefined)
      path.unshift(n.name);
    return path.join('.') || 'part';
  }
  return (outline?.nodes ?? []).flatMap(node => node.templateControls && (node.templateControls.inputs.length || node.templateControls.presets?.length) ? [{
    scope: scope(node.id), presets: node.templateControls.presets ?? [],
    values: node.templateControls.values ?? [], issues: node.templateControls.issues ?? [],
    id: node.id, name: node.name ?? node.id, template: node.templateControls.template,
    inputs: node.templateControls.inputs.map(input => ({ ...input, key: JSON.stringify([node.id, input.name]) })),
  }] : []);
}

export type Groups = ReturnType<typeof templateGroups>;
export type Values = Record<string, string>;
export const humanName = (name: string) => name.replaceAll('_', ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2');

// Assemble a single undoable source change. Keep separators, comments and unchanged
// literal spellings byte-for-byte, even when the arguments are in a different order.
export function templateChange(source: string, groups: Pick<Groups[number], 'inputs'>[], values: Values) {
  const edits = [];
  for (const input of groups.flatMap(g => g.inputs)) {
    const raw = values[input.key];
    if (raw === undefined) continue;
    const value = Number(raw);
    if (!raw.trim() || !Number.isFinite(value) || (input.type === 'Int' && !Number.isSafeInteger(value)))
      return { error: 'Enter ' + (input.type === 'Int' ? 'a whole number' : 'a number') + ' for ' + humanName(input.name) + '.' } as const;
    if (value === input.value) continue;
    const { start, length } = input.valueSpan;
    if (source.slice(start, start + length) !== input.text)
      return { error: 'The source changed. Cancel these edits and try again.' } as const;
    const number = input.type === 'Float' && Number.isInteger(value) ? value + '.0' : String(value);
    const prefix = input.insertPrefix ?? '';
    edits.push({ start, end: start + length, text: prefix + number + input.unit });
  }
  if (!edits.length) return null;
  edits.sort((a, b) => a.start - b.start);
  const start = edits[0].start, end = edits.at(-1)!.end;
  let replacement = '', cursor = start;
  for (const edit of edits) {
    // Several omitted defaults can share the closing angle bracket.
    if (edit.start === cursor && edit.end === cursor && replacement && !edit.text.startsWith(',')) replacement += ', ';
    replacement += source.slice(cursor, edit.start) + edit.text;
    cursor = edit.end;
  }
  return { start, length: end - start, before: source.slice(start, end), replacement,
    next: source.slice(0, start) + replacement + source.slice(end) };
}

export function limitError(field: TemplateInput, value: number) {
  const { minimum: lo, maximum: hi, unit } = field;
  if (lo && (value < lo.value || lo.exclusive && value === lo.value))
    return humanName(field.name) + ' must be ' + (lo.exclusive ? 'above ' : 'at least ') + lo.value + ' ' + unit + ' (' + lo.requirement + ').';
  if (hi && (value > hi.value || hi.exclusive && value === hi.value))
    return humanName(field.name) + ' must be ' + (hi.exclusive ? 'below ' : 'at most ') + hi.value + ' ' + unit + ' (' + hi.requirement + ').';
  return null;
}

// A slider is a coarse gesture. The adjacent numeric edit keeps full precision.
// Never fabricate an endpoint or round an exclusive constraint outwards.
export function sliderRange(field: TemplateInput) {
  const { minimum: lo, maximum: hi } = field;
  if (!lo || !hi || hi.value <= lo.value) return null;
  const whole = field.type === 'Int';
  const step = whole ? 1 : 10 ** Math.floor(Math.log10((hi.value - lo.value) / 100));
  const min = whole ? (lo.exclusive ? Math.floor(lo.value) + 1 : Math.ceil(lo.value))
    : lo.exclusive ? lo.value + step : lo.value;
  const max = whole ? (hi.exclusive ? Math.ceil(hi.value) - 1 : Math.floor(hi.value))
    : hi.exclusive ? hi.value - step : hi.value;
  return min < max && step > 0 && Number.isFinite(step) ? { min, max, step } : null;
}
