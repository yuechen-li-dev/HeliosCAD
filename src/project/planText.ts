/**
 * The project file's text: blocks, fields and lists in Firmament's own shape. Edits replace only the characters they are
 * about, so comments, order and somebody else's changes stay where they were.
 */
export type Value = string | string[];
export interface Field { name: string; value: Value; start: number; end: number; valueStart: number; valueEnd: number }
export interface Block { kind: string; name: string; start: number; open: number; end: number; fields: Field[]; blocks: Block[] }

const word = /[A-Za-z_][\w-]*/y;

export function parseBlocks(text: string): Block[] {
  let at = 0;
  const line = () => text.slice(0, at).split('\n').length;
  const fail = (what: string): never => { throw new Error(`Line ${line()}: ${what}`); };
  const space = () => {
    for (;;) {
      while (/\s/.test(text[at] ?? '')) at++;
      if (text.startsWith('//', at)) { const end = text.indexOf('\n', at); at = end < 0 ? text.length : end; }
      else if (text.startsWith('/*', at)) { const end = text.indexOf('*/', at); if (end < 0) fail('a comment is not closed.'); at = end + 2; }
      else return;
    }
  };
  const name = (what: string) => { word.lastIndex = at; const match = word.exec(text); if (!match) return fail(`expected ${what}.`); at = word.lastIndex; return match[0]; };
  const scalar = (): string => {
    if (text[at] === '"') {
      let out = ''; at++;
      for (; text[at] !== '"'; at++) {
        if (at >= text.length || text[at] === '\n') fail('a text is not closed.');
        if (text[at] !== '\\') { out += text[at]; continue; }
        const next = text[++at]; out += next === 'n' ? '\n' : next ?? '';
      }
      at++; return out;
    }
    const start = at;
    while (at < text.length && !/[;,\]}\n]/.test(text[at]!) && !text.startsWith('//', at)) at++;
    return text.slice(start, at).trim() || fail('a value is missing.');
  };
  const value = (): Value => {
    if (text[at] !== '[') return scalar();
    const list: string[] = []; at++; space();
    while (text[at] !== ']') {
      if (at >= text.length) fail('a list is not closed.');
      list.push(scalar()); space();
      if (text[at] === ',') { at++; space(); } else if (text[at] !== ']') fail('expected a comma or ] in a list.');
    }
    at++; return list;
  };
  const block = (kind: string, start: number): Block => {
    space(); const result: Block = { kind, name: name(`a name after ${kind}`), start, open: 0, end: 0, fields: [], blocks: [] };
    space(); if (text[at] !== '{') fail(`expected { after ${kind} ${result.name}.`);
    result.open = ++at; space();
    while (text[at] !== '}') {
      if (at >= text.length) fail(`${kind} ${result.name} is not closed.`);
      const from = at, key = name('a field or a block'); space();
      if (text[at] === ':') {
        at++; space(); const valueStart = at, read = value(), valueEnd = at;
        if (result.fields.some(f => f.name === key)) fail(`${result.name} states ${key} twice.`);
        space(); if (text[at] === ';') at++;
        result.fields.push({ name: key, value: read, start: from, end: at, valueStart, valueEnd });
      } else result.blocks.push(block(key, from));
      space();
    }
    result.end = ++at; return result;
  };
  const blocks: Block[] = []; space();
  while (at < text.length) { const start = at; blocks.push(block(name('a block'), start)); space(); }
  return blocks;
}

const bare = /^(?:[A-Za-z_][\w-]*|\d{4}-\d\d-\d\d)$/;
export const quote = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n')}"`;
/** Names and dates are written bare, everything else in quotes. */
const written = (value: Value, names: boolean): string => Array.isArray(value) ? `[${value.map(v => written(v, names)).join(', ')}]` : names && bare.test(value) ? value : quote(value);

export type Draft = { kind: string; name: string; fields: [string, Value | undefined, 'name'?][]; };
const indentOf = (text: string, at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1, at))![0];

function body(draft: Draft, indent: string): string {
  const fields = draft.fields.filter((f): f is [string, Value, 'name'?] => f[1] !== undefined && f[1].length > 0);
  return `${draft.kind} ${draft.name} {\n${fields.map(([name, value, kind]) => `${indent}  ${name}: ${written(value, kind === 'name')};`).join('\n')}\n${indent}}`;
}
/** Puts a new block at the end of another. */
export function addBlock(text: string, parent: Block, draft: Draft): string {
  const indent = indentOf(text, parent.start) + '  ', close = parent.end - 1;
  const before = text.slice(0, close).replace(/[ \t]*$/, '');
  return `${before}${before.endsWith('\n') ? '' : '\n'}${indent}${body(draft, indent)}\n${indentOf(text, parent.start)}${text.slice(close)}`;
}
/** Sets a field, adds it, or takes it out when the value is undefined or empty. */
export function setField(text: string, block: Block, name: string, value: Value | undefined, kind?: 'name'): string {
  const field = block.fields.find(f => f.name === name), empty = value === undefined || value.length === 0;
  if (field && empty) {
    // A field alone on its line takes the line with it.
    let { start, end } = field; const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    if (!text.slice(lineStart, start).trim() && /^[ \t]*\r?\n/.test(text.slice(end))) { start = lineStart; end = text.indexOf('\n', end) + 1; }
    else while (text[end] === ' ') end++;
    return text.slice(0, start) + text.slice(end);
  }
  if (empty) return text;
  const next = written(value!, kind === 'name');
  if (field) return text.slice(0, field.valueStart) + next + text.slice(field.valueEnd);
  const last = block.fields.at(-1), at = last ? last.end : block.open;
  const closed = last && text[last.end - 1] !== ';' ? ';' : '';
  const ownLine = !last || text.slice(block.open, block.end).includes('\n');
  const indent = last && ownLine ? indentOf(text, last.start) || indentOf(text, block.start) + '  ' : indentOf(text, block.start) + '  ';
  return `${text.slice(0, at)}${closed}${ownLine ? `\n${indent}` : ' '}${name}: ${next};${text.slice(at)}`;
}
