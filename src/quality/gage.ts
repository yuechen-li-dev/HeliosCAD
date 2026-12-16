import type { CrossedStudy } from '@aetheris/cad';
import { readingError, validateSource, methods, type Row, type RecordSet } from './inspection';
import { records } from './records';

export const gageMethods = methods.filter(m=>!['Visual','Document review'].includes(m));
export type Slot = { part: string; operator: string; trial: number };
export type Observation = Slot & { raw: string; time: string; sourceFile?: import('./measurementFile').SourceFile; reason?: string };
export interface Study {
  schema: 'helios/crossed-gage/1';
  baseline: string; name: string; target: string | null; characteristic: string;
  parts: string[]; operators: string[]; trials: number; tolerance: number;
  method: string; gage: string; details: string; keepInteraction: boolean;
  seed: number; events: Observation[];
}

export const slotKey = (x: Slot) => JSON.stringify([x.part,x.operator,x.trial]);
export const currentReadings = (s: Study) => new Map(s.events.map(x=>[slotKey(x),x]));
export const required = (s: Study) => s.parts.length*s.operators.length*s.trials;
export function width(row: Row) {
  if (!row.limits) throw new Error('Choose a dimension with two specification limits.');
  return Number((row.limits[1]-row.limits[0]).toPrecision(12));
}

// Fisher–Yates within each operator and replicate. Persist the seed and actual run order separately.
export function schedule(s: Study) {
  let seed = s.seed;
  const slots: Slot[] = [];
  for (let trial=1; trial<=s.trials; trial++) for (const operator of s.operators) {
    const parts = [...s.parts];
    for (let i=parts.length-1;i>0;i--) {
      seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
      const j = Math.floor((seed / 4294967296)*(i+1));
      [parts[i],parts[j]] = [parts[j],parts[i]];
    }
    for (const part of parts) slots.push({part,operator,trial});
  }
  return slots;
}

function names(labels: string[], max: number, what: string) {
  if (!Array.isArray(labels) || labels.length<2 || labels.length>max ||
      labels.some(x => typeof x!=='string' || !x || x.trim()!==x || x.length>80 || /^[=+@-]/.test(x) || /[\t\r\n,]/.test(x)) ||
      new Set(labels.map(x=>x.toLowerCase())).size!==labels.length)
    throw new Error(`Enter 2–${max} distinct ${what} separated by commas. IDs cannot start with =, +, @ or -.`);
}

export function validateStudy(s: Study, baseline: string, rows: Row[]) {
  if (s?.schema!=='helios/crossed-gage/1' || s.baseline!==baseline) throw new Error('Open the matching design revision before restoring this study.');
  if (![s.name,s.method,s.gage,s.characteristic].every(x=>typeof x==='string' && x.trim() && x.length<=300)
    || typeof s.details!=='string' || !gageMethods.includes(s.method)) throw new Error('Enter a study name, characteristic, method and gage ID.');
  names(s.parts,100,'part IDs'); names(s.operators,10,'operator IDs');
  if (!Number.isInteger(s.trials) || s.trials<2 || s.trials>10) throw new Error('Choose 2–10 trials per operator and part.');
  if (!Number.isFinite(s.tolerance) || s.tolerance<1e-12 || s.tolerance>1e12) throw new Error('Enter a positive specification width in mm.');
  if (s.target!==null) {
    const row = rows.find(r=>r.key===s.target);
    if (!row || width(row)!==s.tolerance || siteName(row)!==s.characteristic) throw new Error('The characteristic or tolerance has changed.');
  }
  if (!Number.isInteger(s.seed) || s.seed<0 || s.seed>4294967295 || typeof s.keepInteraction!=='boolean' || !Array.isArray(s.events))
    throw new Error('Invalid study settings.');
  const seen = new Set<string>();
  for (const e of s.events) {
    validateSource(e.sourceFile);
    if (!s.operators.includes(e.operator) || !s.parts.includes(e.part) || !Number.isInteger(e.trial) || e.trial<1 || e.trial>s.trials ||
        typeof e.time!=='string' || !Number.isFinite(Date.parse(e.time)) || typeof e.raw!=='string' || readingError(e.raw)) throw new Error('Invalid trial or measurement.');
    if ((e.reason !== undefined && typeof e.reason !== 'string') || seen.has(slotKey(e)) !== Boolean(e.reason?.trim()))
      throw new Error('A duplicate trial needs an explicit correction reason.');
    seen.add(slotKey(e));
  }
}

export const siteName = (row: Row) => [row.item.name,row.target].filter(Boolean).join(' · ');
export function studyInput(s: Study): CrossedStudy {
  const {parts,operators,trials,tolerance,keepInteraction} = s;
  const data=currentReadings(s);
  const missing=schedule(s).find(slot=>!data.has(slotKey(slot)));
  if (missing) throw new Error(`Missing part ${missing.part}, ${missing.operator}, trial ${missing.trial}.`);
  return { parts,operators,trials,tolerance,keepInteraction,
    readings:[...data.values()].map(({part,operator,trial,raw})=>({part,operator,trial,value:Number(raw)})) };
}

export function pasteStudy(s: Study, text: string): Observation[] {
  const [header,...lines] = text.replace(/\r\n?/g,'\n').trimEnd().split('\n');
  const separator = header.includes('\t')?'\t':',';
  const fields = header.split(separator).map(x=>x.trim().toLowerCase());
  const columns=['part','operator','trial','measurement'].map(x=>fields.indexOf(x));
  if (fields.length!==4 || columns.includes(-1) || !lines.length)
    throw new Error('Include a Part, Operator, Trial, Measurement header and at least one reading.');
  if (lines.length>required(s)) throw new Error('More readings than planned. Check the study size.');
  const seen = new Set(currentReadings(s).keys());
  const time = new Date().toISOString();
  return lines.map((line,i)=>{
    const cells=line.split(separator).map(x=>x.trim());
    const [part,operator,trialText,raw]=columns.map(c=>cells[c]);
    const trial=Number(trialText);
    if (cells.length!==4 || !s.parts.includes(part) || !s.operators.includes(operator) || !/^\d+$/.test(trialText)
      || trial<1 || trial>s.trials || readingError(raw)) throw new Error(`Line ${i+2} · Check the part, operator, trial and decimal reading in mm.`);
    const key=slotKey({part,operator,trial});
    if (seen.has(key)) throw new Error(`Line ${i+2} · ${operator} already measured part ${part} in trial ${trial}. Correct it in Readings.`);
    seen.add(key);
    return {part,operator,trial,raw,time};
  });
}

export async function storeStudy(data: RecordSet, s: Study, rows: Row[], create: boolean) {
  validateStudy(s,data.baseline,rows);
  return records(data.baseline, saved=>{
    if (saved.version!==data.version) throw new Error('Another tab changed Quality. Reopen to reload the study.');
    const studies=saved.studies ?? [];
    const previous=studies.find(study=>study.name.toLowerCase()===s.name.toLowerCase());
    if (create && previous) throw new Error('Choose a different study name. That name already exists on this revision.');
    if (!create && !previous) throw new Error('Reopen Quality before continuing this study.');
    return {...saved, studies:[s,...studies.filter(study=>study!==previous)]};
  });
}
