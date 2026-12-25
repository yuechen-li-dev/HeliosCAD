import type { Diagnostic } from '@aetheris/cad';

/**
 * Partdown in Helios. ShapeKit owns the language and builds the part; this reads what an editor and Firmament need
 * (parameters, names, faces) from the published language guide, and reports only what that guide makes certain.
 * It is not a compiler, and holds no part of ShapeKit.
 */
export const isPartdown = (name: string) => /\.part(\.txt)?$/i.test(name);
/** What a part's source, STEP and names files share. */
export const partStem = (name: string) => name.replace(/(\.part(\.txt)?|\.faces\.json|\.ste?p)$/i, '');
export const isFaceNames = (name: string) => /\.faces\.json$/i.test(name);

export interface PartdownName { name: string; kind: string; start: number }
/** `value`, `min` and `max` are in the unit the part writes; `base` is the value in mm or degrees, as exported files record it. */
export interface PartdownParam extends PartdownName { text: string; unit: string; value: number | null; base: number | null; min: number | null; max: number | null; label: string; valueStart: number }
export interface PartdownOutline { title: string; params: PartdownParam[]; names: PartdownName[] }

const directions = ['top', 'bottom', 'left', 'right', 'front', 'back'];
/** The faces the guide gives each feature, besides the six directions. */
const faces: Record<string, string[]> = {
  extrude: ['start', 'end', 'sides', 'side'], revolve: ['start', 'end', 'sides', 'side'], loft: ['start', 'end', 'sides', 'side'], tube: ['start', 'end', 'sides', 'side'],
  cut: ['floor', 'walls', 'wall'], shell: ['floor', 'walls', 'wall'],
  hole: ['wall', 'floor', 'counterbore_wall', 'counterbore_floor', 'countersink'],
};
export const keywords = ['part', 'param', 'let', 'sketch', 'on', 'in', 'frame', 'use', 'datum', 'tolerance', 'material', 'color', 'made', 'by', 'or', 'mass', 'com', 'check', 'fit',
  'bought', 'designation', 'warning', 'assembly', 'joint', 'pose', 'close', 'planned'];
/** Heads of a dotted name that no line of the file defines. */
const builtIn = new Set(['size', 'world', 'ground']);

/** Comments and strings as spaces, so offsets stay the source's own. */
function code(source: string) {
  return source.replace(/\/\/[^\r\n]*|"(?:[^"\\\r\n]|\\.)*"?/g, text => ' '.repeat(text.length));
}
const units: Record<string, [kind: string, scale: number]> = { mm: ['length', 1], cm: ['length', 10], m: ['length', 1000], inch: ['length', 25.4], in: ['length', 25.4], ft: ['length', 304.8],
  deg: ['angle', 1], rad: ['angle', 180 / Math.PI] };
const round = (value: number) => Number(value.toPrecision(12));
/** A plain number with or without its unit: `30`, `30 mm`, `3/4 inch`, `1 1/8 inch`. Null for a formula. */
function quantity(text: string | undefined) {
  const match = /^(?:(-?\d+)[ \t]+(?=\d+\/))?(-?\d+(?:\.\d+)?)(?:\/(\d+))?(?:[ \t]*([A-Za-z]+))?$/.exec(text?.trim() ?? '');
  if (!match) return null;
  const [, whole, over, under, unit = ''] = match, part = Number(over) / Number(under ?? 1);
  return { value: whole === undefined ? part : Number(whole) + (whole.startsWith('-') ? -part : part), unit };
}
/** Where a range begins. `in` is also a spelling of inch. */
const range = String.raw`\bin\b(?=[ \t]+(?!in\b)\S)`;
const paramLine = new RegExp(String.raw`^([ \t]*)param[ \t]+([a-z_]\w*)[ \t]*(?::[ \t]*(\w+)[ \t]*)?=([ \t]*)([^\r\n]*?)(?=[ \t]*(?:${range}|\r?$))(?:[ \t]*${range}[ \t]+([^\r\n]*?)\.\.([^\r\n]*?))?[ \t]*\r?$`, 'gm');

export function outline(source: string): PartdownOutline {
  const text = code(source);
  const params: PartdownParam[] = [], names: PartdownName[] = [];
  const add = (match: RegExpMatchArray, name: string, kind: string) => names.push({ name, kind, start: match.index! + match[0].indexOf(name, match[1].length) });
  for (const match of text.matchAll(paramLine)) {
    const [, indent, name, declared, gap, written, low, high] = match;
    const valueStart = match.index! + match[0].indexOf('=') + 1 + gap.length;
    const line = source.slice(match.index!, match.index! + match[0].length);
    const own = quantity(written), top = quantity(high), bottom = quantity(low), unit = own?.unit ?? '';
    // A range may have another unit than the value, written once at its end.
    const bound = (value: number, from: string) => from === unit ? value : units[from]?.[0] === units[unit]?.[0] && units[from] ? round(value * units[from][1] / units[unit][1]) : null;
    params.push({ name, kind: declared ?? units[unit]?.[0] ?? '', text: written.slice(0, written.length - unit.length).trimEnd(), unit, value: own?.value ?? null,
      base: own && round(own.value * (units[unit]?.[1] ?? 1)), min: bottom && bound(bottom.value, bottom.unit || top?.unit || ''), max: top && bound(top.value, top.unit),
      label: /"((?:[^"\\]|\\.)*)"/.exec(line)?.[1] ?? '', start: match.index! + match[0].indexOf(name, indent.length + 5), valueStart });
  }
  for (const param of params) names.push({ name: param.name, kind: 'param', start: param.start });
  for (const match of text.matchAll(/^([ \t]*)(let|sketch|frame|use|datum|tolerance|joint|pose|fit|physics)[ \t]+([A-Za-z_]\w*)/gm))
    names.push({ name: match[3], kind: match[2], start: match.index! + match[0].length - match[3].length });
  for (const match of text.matchAll(/(^[ \t]*|[{][ \t]*)([a-z_]\w*)[ \t]*=[ \t]*([a-z_]+)[ \t]*\(/gm)) add(match, match[2], match[3]);
  return { title: /^[ \t]*(?:part|assembly)[ \t]+"([^"\r\n]*)"/m.exec(source)?.[1] ?? '', params, names: names.sort((a, b) => a.start - b.start) };
}

export function faceWords(kind: string): string[] | null { return kind in faces ? [...directions, ...faces[kind], 'near'] : null; }

export function analyze(source: string, file: string): Diagnostic[] {
  const text = code(source), found: Diagnostic[] = [];
  const report = (code: string, message: string, start: number, length: number) => {
    const before = source.slice(0, start);
    found.push({ severity: 'error', code, message, source: { source: file, start, length, line: before.split('\n').length, column: start - (before.lastIndexOf('\n') + 1) + 1 } } as Diagnostic);
  };
  const header = /^\s*partdown[ \t]+(\d+)\b/.exec(text);
  if (!header) report('partdown-header', 'A Partdown file starts with "partdown 3".', 0, Math.min(1, source.length));
  else if (header[1] !== '2' && header[1] !== '3') report('partdown-header', `Helios reads partdown 2 and 3, not partdown ${header[1]}.`, header.index, header[0].length);

  const open: { char: string; at: number }[] = [], pair: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < text.length; i++) {
    if ('([{'.includes(text[i])) open.push({ char: text[i], at: i });
    else if (')]}'.includes(text[i])) {
      if (open.at(-1)?.char === pair[text[i]]) open.pop();
      else {
        const left = open.at(-1);
        if (left) report('partdown-bracket', `This "${left.char}" is never closed.`, left.at, 1);
        else report('partdown-bracket', `This "${text[i]}" closes nothing.`, i, 1);
        return found;
      }
    }
  }
  if (open.length) { report('partdown-bracket', `This "${open.at(-1)!.char}" is never closed.`, open.at(-1)!.at, 1); return found; }

  const { params, names } = outline(source);
  for (const param of params)
    if (param.value !== null && (param.min !== null && param.value < param.min || param.max !== null && param.value > param.max))
      report('partdown-range', `${param.name} is ${show(param)}, outside its own range ${param.min}..${param.max}${param.unit && ` ${param.unit}`}.`, param.valueStart, param.text.length);
  const defined = new Map<string, PartdownName>();
  // The shapes of two sketches may share a name; everything else has one meaning in the file.
  const shapes = sketchRanges(text);
  for (const name of names) {
    if (shapes.some(([from, to]) => name.start > from && name.start < to)) continue;
    if (defined.has(name.name)) report('partdown-duplicate', `"${name.name}" is already defined. Each name has one line of its own.`, name.start, name.name.length);
    else defined.set(name.name, name);
  }
  for (const match of text.matchAll(/(?<![\w.\])])([a-z_]\w*)((?:\[[^\][]*\])?)\.([a-z_]\w*)/g)) {
    const [, head, index, word] = match, at = match.index!;
    const target = defined.get(head);
    if (!target) {
      if (!builtIn.has(head) && !names.some(n => n.name === head)) report('partdown-unknown-name', `"${head}" is not defined in this file.`, at, head.length);
      continue;
    }
    if (target.start > at) { report('partdown-order', `"${head}" is defined further down. Partdown defines a name above the lines that use it.`, at, head.length); continue; }
    const words = faceWords(target.kind);
    if (words && !words.includes(word)) report('partdown-unknown-face', `A ${target.kind} has no face "${word}". It has ${words.join(', ')}.`, at + head.length + index.length + 1, word.length);
  }
  return found;
}

function sketchRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const match of text.matchAll(/^[ \t]*sketch\b[^\r\n{]*\{/gm)) {
    let depth = 0, i = match.index! + match[0].length - 1;
    for (; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) break; }
    ranges.push([match.index! + match[0].length - 1, i]);
  }
  return ranges;
}

export interface PartdownSuggestion { label: string; kind: 'face' | 'name' | 'keyword'; detail: string }
/** What may follow at an offset: a feature's faces after its dot, else the names defined above and the words that begin a line. */
export function complete(source: string, offset: number): PartdownSuggestion[] {
  const before = code(source).slice(0, offset);
  if (before.length && source.slice(before.lastIndexOf('\n') + 1, offset) !== before.slice(before.lastIndexOf('\n') + 1) && /"[^"]*$|\/\//.test(source.slice(before.lastIndexOf('\n') + 1, offset).replace(/"[^"]*"/g, ''))) return [];
  const { names, params } = outline(source);
  const dotted = /([a-z_]\w*)(?:\[[^\][]*\])?\.\w*$/.exec(before);
  if (dotted) {
    const target = names.find(n => n.name === dotted[1]);
    return (target && faceWords(target.kind) || []).map(label => ({ label, kind: 'face', detail: `face of ${target!.name}` }));
  }
  const above = names.filter(n => n.start < offset);
  return [...new Map(above.map(n => [n.name, n])).values()].map((n): PartdownSuggestion => ({ label: n.name, kind: 'name', detail: describe(n, params) }))
    .concat(keywords.map(label => ({ label, kind: 'keyword', detail: '' })));
}

const show = (param: PartdownParam) => param.text + (param.unit && ` ${param.unit}`);
function describe(name: PartdownName, params: PartdownParam[]) {
  const param = params.find(p => p.name === name.name);
  if (!param) return name.kind;
  return `${param.kind && `${param.kind} = `}${show(param)}${param.min !== null ? ` in ${param.min}..${param.max}${param.unit && ` ${param.unit}`}` : ''}${param.label ? ` · ${param.label}` : ''}`;
}
/** The definition under an offset, for hover and go to definition. */
export function lookup(source: string, offset: number): (PartdownName & { detail: string; from: number; to: number }) | null {
  for (const match of code(source).matchAll(/[A-Za-z_]\w*/g)) {
    const from = match.index!, to = from + match[0].length;
    if (offset < from || offset > to) continue;
    const { names, params } = outline(source);
    const name = names.find(n => n.name === match[0]);
    return name ? { ...name, detail: describe(name, params), from, to } : null;
  }
  return null;
}

/** The source with one parameter's plain number changed, in the unit it is written in, or null when it is a formula or leaves its range. */
export function setParam(source: string, name: string, value: number): string | null {
  const param = outline(source).params.find(p => p.name === name);
  if (!param || param.value === null || !Number.isFinite(value) || param.min !== null && value < param.min || param.max !== null && value > param.max) return null;
  return source.slice(0, param.valueStart) + String(value) + source.slice(param.valueStart + param.text.length);
}

export interface FaceNames { sourceSha256?: string; sourceFile?: string; parameters: Record<string, { value: number; unit: string }>; faces: Record<string, number[]> }
export function readFaceNames(text: string | undefined): FaceNames | null {
  try { const value = JSON.parse(text ?? '') as FaceNames & { schema?: string }; return value.schema === 'aetheris/step-face-names/v1' && value.faces && typeof value.faces === 'object' ? { ...value, parameters: value.parameters ?? {} } : null; }
  catch { return null; }
}
export async function sourceSha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.replace(/\r/g, '')));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export type PartdownBuild = { state: 'current' | 'changed' | 'unbuilt'; family: boolean; step: string; names: string; faceNames: FaceNames | null };
/** Whether the STEP and names files beside a part were built from the part as it is now. */
export async function buildState(file: string, documents: Readonly<Record<string, string>>): Promise<PartdownBuild> {
  const stem = partStem(file), names = `${stem}.faces.json`, step = `${stem}.step`;
  const faceNames = readFaceNames(documents[names]);
  // A family has no STEP file of its own, only its members'.
  const members = Object.keys(documents).filter(name => name.startsWith(`${stem}.variants/`) && isFaceNames(name)).map(name => readFaceNames(documents[name]));
  if (!(step in documents) && members.length) {
    const hash = await sourceSha256(documents[file]);
    return { state: members.every(m => m?.sourceSha256 === hash) ? 'current' : 'changed', family: true, step, names, faceNames: null };
  }
  if (!(step in documents) || !faceNames) return { state: 'unbuilt', family: false, step, names, faceNames };
  return { family: false, state: faceNames.sourceSha256 === await sourceSha256(documents[file]) ? 'current' : 'changed', step, names, faceNames };
}

const identifier = (name: string) => { const text = name.split('/').at(-1)!.replace(/\..*$/, '').replace(/[^A-Za-z0-9_]/g, '_').replace(/^(?=\d)/, '_'); return text[0].toUpperCase() + text.slice(1); };
/** A Declare block for an exported part, with the values it was built with. The person adds the faces that matter. */
export function declaration(step: string, documents: Readonly<Record<string, string>>, root = '', locator = partStem(step)): { name: string; text: string } {
  const stem = partStem(step), names = readFaceNames(documents[`${stem}.faces.json`]);
  let name = identifier(stem);
  for (let n = 2; new RegExp(`\\b${name}\\b`).test(root); n++) name = `${identifier(stem)}${n}`;
  const type: Record<string, string> = { mm: 'Length', deg: 'Angle' };
  const params = Object.entries(names?.parameters ?? {}).filter(([, p]) => type[p.unit]).map(([key, p]) => `    Param ${key}: ${type[p.unit]} = ${p.value}${p.unit}\n`).join('');
  return { name, text: `Declare ${name} {\n    from: Step("${locator}")\n${params}}\n` };
}
/** An assembly that shows one declared part. */
export function partProject(step: string, documents: Record<string, string>): { root: string; documents: Record<string, string> } {
  const stem = partStem(step), { name, text } = declaration(step, documents, '', stem.split('/').at(-1)), view = `${name}View`, root = `${stem}.firmasm`;
  return { root, documents: { ...documents, [root]: `${text}\nAssembly ${view} {\n    <Assembly ${view}>\n        <Part Body = ${name}> Placement { from: Origin; to: World; } </Part>\n    </Assembly>\n    anchor: ${view};\n}\n` } };
}

const folder = (name: string) => name.slice(0, name.lastIndexOf('/') + 1), base = (name: string) => name.slice(name.lastIndexOf('/') + 1);
export interface AddedFiles { documents: Record<string, string>; added: string[]; replaced: string[]; declared: string[] }
/**
 * Adds files to an open project. A file the project already has is replaced where it is, which is how a rebuilt part comes
 * back; a part's files stay together. A new STEP part gets a Declare block in a .firmasm root and is left for the author to place.
 */
export function addFiles(root: string, documents: Readonly<Record<string, string>>, files: Readonly<Record<string, string>>): AddedFiles {
  const next = { ...documents }, added: string[] = [], replaced: string[] = [], declared: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    const same = Object.keys(documents).filter(name => base(name) === file);
    if (same.length > 1) throw new Error(`The project has several files named ${file}: ${same.join(', ')}. Give the new one another name.`);
    const related = Object.keys(documents).find(name => partStem(name) !== name && base(partStem(name)) === partStem(file) && partStem(file) !== file);
    // The members of a part family are named by their parameters and lie in a folder beside its source.
    const member = /^[a-z_]\w*=-?[\d.]/.test(file), sources = member ? Object.keys({ ...documents, ...files }).filter(isPartdown) : [];
    if (member && !same.length && sources.length !== 1) throw new Error(`Helios cannot tell which part ${file} belongs to. Open the project as a .helios.zip.`);
    const name = same[0] ?? (member ? `${partStem(Object.keys(documents).find(n => base(n) === base(sources[0])) ?? folder(root) + sources[0])}.variants/` : related ? folder(related) : folder(root)) + file;
    (name in documents ? replaced : added).push(name);
    next[name] = text;
  }
  if (/\.firmasm$/i.test(root)) for (const step of added.filter(name => /\.ste?p$/i.test(name) && !name.includes('.variants/'))) {
    const stem = partStem(step), locator = stem.startsWith(folder(root)) ? stem.slice(folder(root).length) : null;
    if (locator === null || next[root].includes(`"${locator}"`)) continue;
    const { name, text } = declaration(step, next, next[root], locator), eol = next[root].includes('\r\n') ? '\r\n' : '\n';
    next[root] = next[root].trimEnd() + eol + eol + text.replaceAll('\n', eol);
    declared.push(name);
  }
  return { documents: next, added, replaced, declared };
}
