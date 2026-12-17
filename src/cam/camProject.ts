import type { Aetheris } from '@aetheris/cad';
import { strToU8, zipSync } from 'fflate';
import { mm, presets, type Preset } from './presets';
import block from '../../../Aetheris/fixtures/Canonical/CNC/machined-block.firmament?raw';
import template from '../../../Aetheris/fixtures/Canonical/CNC/bearing-mount-production.firmament?raw';
import shop from '../../../Aetheris/fixtures/Canonical/CNC/shop.firmament?raw';

const templates = { 'bearing-mount': template, 'machined-block': block };
export const defaultsFor = (preset: Preset) => ({
  ...preset.stock, clearance: '5', maxRpm: '10000',
  maxFeed: '2000', coolant: 'Flood', slots: '12', strategy: 'original', passOrder: 'original',
});
export type Settings = Record<keyof ReturnType<typeof defaultsFor>, string>;
export type Build = Awaited<ReturnType<Aetheris['buildCnc']>>;
type Characteristic = { name?: string | null; featureId: string };
export interface Inspection {
  datums: { label: string; target: string }[];
  holes: Characteristic[];
  dimensions: Characteristic[];
  controls: Characteristic[];
  notes: { text: string; featureId: string }[];
}
export interface Timing {
  feedMinutes: number;
  rapidMm: number;
  passes: { selectsTool: boolean }[];
}

export type Panel = 'Review' | 'Part' | 'Replay' | '3D stock' | 'Time' | 'Toolpaths' | 'Stock' | 'Coverage' | 'Tools' | 'Package';
export interface Result {
  build: Build;
  job: {
    canPost: boolean;
    material: string;
    removal: { inspection?: Inspection | null; blank: { width: number; depth: number; top: number; bottom: number } };
    manufacturing?: { boreCapability?: {characteristic:string;selected:string|null;trials:{
      declaration:{name:string};lower:number|null;upper:number|null
    }[]} | null; features: { feature: string | null; feedMinutes: number }[] };
    complete: boolean;
    verification?: { verified: boolean; status: string; columns: number; removed: number; pitch: number };
    controller?: { events: number; clockwiseArcs: number; counterclockwiseArcs: number; sha256: string; stock: { verified: boolean } };
    coverage: { planned: number; missing: number; blocked: number }[];
    comparison?: { selected: string; baseline: Timing };
    schedule?: { originalSelections: number; originalRapidMm: number; reason: string | null };
    setups: {
      name: string;
      machine?: { name: string; maxSlot: number };
      tools: { slot: number; name: string }[];
      process: { ready: boolean; passes: { slot: number }[]; findings: { code: string; tool?: string | null }[];
        toolChanges: number; timing?: Timing };
    }[];
  };
}

// Only change declared stock and machine settings. Verify the resulting source from scratch.
// The compiler owns every geometric, tool and process constraint.
function replace(text: string, anchor: string, next: string) {
  if (text.split(anchor).length !== 2) throw new Error('The installed shop template has changed. Update the Helios CAM preset.');
  return text.replace(anchor, () => next);
}

export function project(source: string, values: Settings, preset: Preset = presets[0]) {
  const defaults = defaultsFor(preset);
  for (const [key, input] of Object.entries(values)) {
    const valid = key === 'strategy' ? ['original', 'compare'].includes(input)
      : key === 'passOrder' ? ['original', 'group'].includes(input)
      : key === 'coolant' ? ['Flood', 'Off'].includes(input)
      : (['maxRpm', 'slots'].includes(key) ? /^\d+$/ : /^\d+(\.\d+)?$/).test(input) &&
        Number.isFinite(Number(input)) && Number(input) > 0;
    if (!valid) throw new Error('Check the highlighted setup values. Use positive dimensions and whole numbers for RPM and tool slots.');
  }
  // A flat project also opens directly in the CLI outside the Aetheris checkout.
  const target = preset.target.split('/').at(-1)!;
  let job = preset.id === 'generated' ? preset.proposal.source : replace(templates[preset.id], preset.target, target);
  if (values.passOrder === 'group') job = replace(job, '// passOrder:', 'passOrder:');
  if (values.strategy === 'compare') {
    if (preset.id === 'generated') throw new Error('Use the generated tool plan for this setup.');
    for (const field of ['islandRoughingOptions', 'islandFloorOptions'])
      job = replace(job, '// ' + field + ':', field + ':');
  }
  for (const key of ['width', 'depth', 'top', 'clearance'] as const) {
    if (values[key] === defaults[key]) continue;
    if (key === 'top' && preset.id === 'generated') {
      const { bottom, top } = preset.proposal.blank;
      job = replace(job, 'top: ' + mm(top) + 'mm', 'top: ' + mm(bottom + Number(values.top)) + 'mm');
    } else {
      job = replace(job, key + ': ' + defaults[key] + 'mm', key + ': ' + values[key] + 'mm');
    }
  }
  let library = replace(shop.replaceAll('\r\n','\n'), 'maxRpm: 10000', 'maxRpm: ' + values.maxRpm);
  library = replace(library, 'maxFeedMmPerMin: 2000.0', 'maxFeedMmPerMin: ' + (values.maxFeed.includes('.') ? values.maxFeed : values.maxFeed + '.0'));
  library = replace(library, 'maxSlot: 12', 'maxSlot: ' + values.slots);
  library = replace(library, 'maxSlot: ' + values.slots + '\n    coolant: "Flood"', 'maxSlot: ' + values.slots + '\n    coolant: "' + values.coolant + '"');
  return { [preset.root]: job, 'shop.firmament': library, [target + '.firmament']: source };
}

/** Editable, unverified inputs only. Program delivery is separately gated in packageZip. */
export function setupZip(source: string, settings: Settings, preset: Preset) {
  const inputs = project(source, settings, preset);
  const files = Object.fromEntries(Object.entries(inputs).map(([path, text]) => [path, strToU8(text)]));
  return new Blob([Uint8Array.from(zipSync(files)).buffer], { type: 'application/zip' });
}

export function packageZip({ build, job }: Result) {
  if (!job.canPost || !build.program || !build.receipt) throw new Error('Recheck the setup before downloading.');
  const files: Record<string, Uint8Array> = {
    'program.ngc': strToU8(build.program), 'replay.json': strToU8(build.receipt),
    'review.html': strToU8(build.reviewHtml), 'job.json': strToU8(build.jobJson),
  };
  for (const [name, text] of Object.entries(build.inputs)) {
    if (!/^[\w.-]+$/.test(name) || name === '..' || name === '.') throw new Error('Unexpected package input path.');
    files['inputs/' + name] = strToU8(text);
  }
  return new Blob([Uint8Array.from(zipSync(files, { level: 1 })).buffer], { type: 'application/zip' });
}
