import type { CharacteristicPlan } from '@aetheris/cad';
import type { ProjectSnapshot } from '../app/projectSnapshot';
import { stepTextSha256 } from '../app/localProject';

type Entry = CharacteristicPlan['items'][number];
export type Row = Entry & { key: string; target: string; faces: readonly number[]; limits: [number, number] | null };
export const methods = ['Caliper', 'Ruler', 'AOI', 'Micrometer', 'Bore gauge', 'Depth gauge', 'CMM', 'Optical', 'Visual', 'Document review', 'Other'];
export interface Reading {
  key: string; operator: string; method: string; instrument: string; raw: string; comment: string;
  time: string; sourceFile?: import('./measurementFile').SourceFile; file?: { name: string; hash: string };
}
export interface Article {
  serial: string; reference: string; readings: Reading[]; files: Record<string, Uint8Array>;
}
export interface RecordSet { baseline: string; version: number; articles: Article[]; studies?: import('./gage').Study[]; capabilityRuns?: import('./capability').Run[]; citations?: import('./dfm').Citation[] }

export function inspectionRows(plan: CharacteristicPlan): Row[] {
  const keys = new Set<string>();
  return plan.items.flatMap(entry => {
    const { item, source } = entry;
    const { minimum, maximum } = item.requirement ?? {};
    const limits: Row['limits'] = !entry.review && !item.basic && typeof minimum === 'number' && typeof maximum === 'number'
      && Number.isFinite(minimum) && Number.isFinite(maximum) && minimum <= maximum ? [minimum, maximum] : null;
    return (entry.sites.length ? entry.sites : [{ target: item.targets.join(', '), faces: item.faces }]).map(site => {
      const key = JSON.stringify([source, item.record, item.name, item.kind, site.target, source === 'STEP' ? item.featureId : null]);
      if (keys.has(key)) throw new Error('Ambiguous inspection identity for ' + item.name + '. Check the PMI targets.');
      keys.add(key);
      return { ...entry, ...site, key, limits };
    });
  });
}

export async function baselineId(project: ProjectSnapshot, plan: CharacteristicPlan) {
  const documents = await Promise.all(Object.keys(project.documents).sort().map(async path =>
    [path, await stepTextSha256(project.documents[path])]));
  return stepTextSha256(JSON.stringify([project.root, documents, plan]));
}

export function requirement({ item, limits }: Row) {
  if (item.note) return item.note;
  if (limits) return limits.join(' – ') + ' mm';
  if (item.zoneTolerance != null) return [item.zoneForm, item.zoneTolerance + ' mm', ...item.modifiers, ...item.datumReferences].filter(Boolean).join(' · ');
  if (item.nominal != null) return (item.basic ? 'Basic ' : '') + item.nominal + ' mm · review';
  return item.kind + ' · ' + item.targets.join(', ');
}

// Decimal mm only. Compare against the compiler's limits before any display rounding.
export function readingError(value: string) {
  return /^[-+]?\d{1,6}(?:\.\d{1,9})?$/.test(value) ? null : 'Enter millimetres with a decimal point and up to nine decimal places.';
}
export function status(row: Row, value?: Reading) {
  if (!value) return 'Missing';
  if (!row.limits || !value.raw) return 'Review';
  const [low, high] = row.limits;
  return +value.raw < low ? 'Below' : +value.raw > high ? 'Above' : 'In limits';
}
export function outside(row: Row, value: Reading) {
  return ['Above', 'Below'].includes(status(row, value));
}
export const lane = (operator: string, method: string) => JSON.stringify([operator.trim().toLowerCase(), method]);
export function current(readings: Reading[]) {
  const result = new Map<string, Map<string, Reading>>();
  for (const value of readings) {
    const site = result.get(value.key) ?? new Map<string, Reading>();
    site.set(lane(value.operator, value.method), value);
    result.set(value.key, site);
  }
  return result;
}
export function summary(row: Row, readings?: Map<string, Reading>) {
  const values = Array.from(readings?.values() ?? []);
  if (!values.length) return 'Missing';
  if (values.some(r => outside(row, r))) return 'Outside';
  if (values.some(r => status(row, r) === 'Review')) return 'Review';
  return 'In limits';
}

export function validateSource(source?:import('./measurementFile').SourceFile) {
  if(source!==undefined && (!source || typeof source.name!=='string' || !source.name ||
    typeof source.sha256!=='string' || !/^[a-f0-9]{64}$/.test(source.sha256))) throw new Error('Invalid import reference.');
}

export function validateReading(row: Row, reading: Reading, previous?: Reading) {
  validateSource(reading.sourceFile);
  if (!reading.operator.trim() || !methods.includes(reading.method)) throw new Error('Identify the operator and measurement method.');
  if (reading.method === 'Other' && !reading.instrument.trim()) throw new Error('Describe the measurement method.');
  if (row.limits) {
    const error = readingError(reading.raw);
    if (error) throw new Error(error);
  } else if (reading.raw || (!reading.comment.trim() && !reading.file)) {
    throw new Error('Add a review note or attach evidence for this requirement.');
  }
  if (previous && !reading.comment.trim()) throw new Error('Explain the correction. The original reading stays in the history.');
}

// Exact labels let a spreadsheet move rows without moving a value to the wrong site.
const header = ['Characteristic', 'Target', 'Reading (mm)'];
export function worksheet(rows: Row[]) {
  return [header, ...rows.filter(r => r.limits).map(row => [row.item.name, row.target, ''])]
    .map(line => line.map(value => {
      if (/^[=+@-]|[\t\r\n]/.test(value)) throw new Error('Cannot safely export this selector as a spreadsheet key. Use the site form.');
      return value;
    }).join('\t')).join('\r\n');
}

// A block shares a parent callout and site set. Match each column by target, never by face order.
export function pasteGrid(rows: Row[], start: Row) {
  const family = rows.filter(r => r.limits && r.item.record === start.item.record && r.source === start.source);
  const columns = [...new Set(family.map(r => r.item.name))];
  const sites = family.filter(r => r.item.name === start.item.name);
  return sites.slice(sites.indexOf(start)).map(site =>
    columns.slice(columns.indexOf(start.item.name)).map(name => family.find(r => r.item.name === name && r.target === site.target)));
}

export function stage(rows: Row[], start: Row, text: string, format: 'TSV' | 'CSV') {
  const grid = pasteGrid(rows, start);
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  const delimiter = format === 'TSV' ? '\t' : ',';
  const input = lines.map(line => line.split(delimiter).map(s => s.trim()));
  if (input.some(r => r.length !== input[0].length)) throw new Error('Each row must have the same number of columns.');
  if (input[0][0] === header[0]) {
    if (input[0].join('\t') !== header.join('\t')) throw new Error('Use the three columns in the readings template.');
    const used = new Set<string>();
    const result = input.slice(1).flatMap(([name,target,raw],i) => {
      const matches = rows.filter(r => r.limits && r.item.name === name && r.target === target);
      if (matches.length !== 1 || used.has(matches[0].key)) throw new Error('Duplicate or unknown site at line ' + (i+2));
      const row = matches[0];
      used.add(row.key);
      if (!raw) return [];
      if (readingError(raw)) throw new Error('Check the reading at line ' + (i+2));
      return [{ row, raw }];
    });
    if (!result.length) throw new Error('Fill in at least one reading.');
    return result;
  }
  const mapped = input[0][0] === 'Target';
  const headers = mapped ? input.shift()!.slice(1) : [];
  if (!input.length || (mapped && (!headers.length || new Set(headers).size !== headers.length))) throw new Error('Check header names and supply at least one row.');
  const used = new Set<string>();
  return input.flatMap((cells, i) => {
    const target = mapped ? cells[0] : null;
    const line = mapped ? grid.find(g => g[0]?.target === target) : grid[i];
    return (mapped ? cells.slice(1) : cells).map((raw, j) => {
      const row = mapped ? line?.find(r => r?.item.name === headers[j]) : line?.[j];
      if (!row || used.has(row.key)) throw new Error('Extra, duplicate or unknown target or column. Check the mapping below.');
      used.add(row.key);
      if (readingError(raw)) throw new Error(`Row ${i+1}, column ${j+1}. ${readingError(raw)}`);
      return { row, raw };
    });
  });
}
