import type { LanguageEditOperation, LanguageOutline, OutlineNode, SelectionDescription } from '@aetheris/cad';
import { bodyParent } from '../graph/graphAuthoring';
import { acuteAngle, planeDistance, sameLine, type LabelFace } from './geometry';
import { holeTarget, holeUnits, nativeHoleOf, unitName, unitTarget, type RecognizedHole } from './holes';

/** The records Label writes. Each maps to one `Pmi` declaration. */
export type LabelRecord = 'Recognize' | 'Reference' | 'Datum' | 'Distance' | 'HoleDiameter' | 'Note'
  | 'Straightness' | 'Flatness' | 'Roundness' | 'Cylindricity' | 'Parallelism' | 'Perpendicularity' | 'Angularity' | 'Position'
  | 'LineProfile' | 'SurfaceProfile' | 'CircularRunout' | 'TotalRunout';
export type ZoneForm = 'Cylindrical' | 'Spherical' | 'BetweenSurfaces';
/** Modifiers that apply to any control; a material condition (Ⓜ/Ⓛ) only to a feature of size. */
export const CONTROL_MODIFIERS = ['FreeState', 'Statistical', 'CommonZone'] as const;
export type ControlModifier = typeof CONTROL_MODIFIERS[number];

/** Two directions within this many degrees count as parallel (or perpendicular). Imported planes that are meant to be
 * parallel agree to far better than this; planes that are not are far outside it. */
export const RELATION_DEGREES = 0.5;

export interface LabelDatum { readonly name: string; readonly selector: string; readonly face: LabelFace | null; readonly nodeId: string }
export interface LabelRecordEntry { readonly nodeId: string; readonly kind: string; readonly name: string; readonly target: string | null; readonly fields: Readonly<Record<string, string>> }

export interface LabelAction {
  readonly id: string;
  readonly record: LabelRecord;
  readonly title: string;
  /** Why it cannot be applied to this selection; null when it can. */
  readonly disabled: string | null;
  readonly target: string | null;
  /** The two faces a distance runs between, from the first to the second. */
  readonly between?: readonly [string, string];
  /** A measured size (diameter, distance) the nominal starts from. */
  readonly measured: number | null;
  /** `band`: a size with +/− allowances; `zone`: a geometric tolerance value; `none`. */
  readonly tolerance: 'band' | 'zone' | 'none';
  readonly zone: ZoneForm | null;
  /** Zone forms the author may pick instead of `zone` (an axis control may be Ø or between planes). */
  readonly zones?: readonly (ZoneForm | null)[];
  readonly datums: 'none' | 'required' | 'optional';
  /** Datum references preselected, in precedence order. */
  readonly defaultDatums: readonly string[];
  /** Datums the record may reference: only these are offered by the picker. */
  readonly allowedDatums: readonly string[];
  /** Whether a material condition (Ⓜ or Ⓛ) applies: the target is a feature of size. */
  readonly modifiers: boolean;
  readonly nameStem: string;
  /** A face that must become a datum for this record (the second of two picked faces), with its proposed letter. */
  readonly newDatum: { readonly selector: string; readonly letter: string } | null;
  readonly fits: boolean;
  /** For Recognize: the faces of each hole to name, on one body. */
  readonly recognize?: { readonly body: string; readonly holes: readonly (readonly string[])[] };
  /** For a Reference: the field that names what it measures, and the faces or edge in it. */
  readonly reference?: { readonly form: 'between' | 'target' | 'edge'; readonly selectors: readonly string[] };
  /** The record this one takes the place of, keeping its name. */
  readonly replaces?: { readonly nodeId: string; readonly name: string };
  /** For a quantity callout on several holes. */
  readonly quantity?: number;
}

export interface LabelValues {
  readonly name: string;
  readonly nominal?: number;
  readonly plus?: number;
  readonly minus?: number;
  readonly tolerance?: number;
  readonly datumRefs?: readonly string[];
  readonly maximumMaterial?: boolean;
  readonly material?: 'MaximumMaterial' | 'LeastMaterial' | null;
  readonly extraModifiers?: readonly ControlModifier[];
  /** The zone form chosen from `zones`; undefined keeps the action's. */
  readonly zone?: ZoneForm | null;
  readonly text?: string;
  readonly newDatumName?: string;
}

const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ'.split('');
const LABEL_DEFAULTS = { measured: null, tolerance: 'zone', zone: null, datums: 'none', defaultDatums: [], allowedDatums: [], modifiers: false, newDatum: null, fits: false } as const;
export const PART_NOTE: LabelAction = { ...LABEL_DEFAULTS, id: 'note', record: 'Note', title: 'Note', disabled: null, target: null, tolerance: 'none', nameStem: 'Note' };
/** The next datum letter not used by any declaration (I, O and Q are never datum letters). */
export function nextDatumLetter(outline: LanguageOutline | null, also: readonly string[] = []) {
  const taken = new Set([...(outline?.nodes ?? []).map(n => n.name), ...also]);
  return LETTERS.find(l => !taken.has(l)) ?? null;
}

function field(node: OutlineNode, name: string) {
  return node.fields.find(f => f.name.toLowerCase() === name.toLowerCase())?.text ?? null;
}
/** Every record in the model's `Pmi` blocks. */
export function pmiRecords(outline: LanguageOutline | null): LabelRecordEntry[] {
  const nodes = outline?.nodes ?? [];
  const blocks = new Set(nodes.filter(n => n.kind === 'Pmi').map(n => n.id));
  return nodes.filter(n => n.parentId && blocks.has(n.parentId)).map(n => ({
    nodeId: n.id, kind: n.kind, name: n.name ?? '', target: field(n, 'target'),
    fields: Object.fromEntries(n.fields.map(f => [f.name, f.text])),
  }));
}

/** Faces Label can name: imported faces by source entity, native faces by the selector the compiler gives them. */
const STABLE = new Set(['ImportedStable', 'AuthoredStable', 'DerivedStable']);
const usable = (pick: SelectionDescription) => pick.topologyKind !== 'Edge' && STABLE.has(pick.sourceAddressability) && !!pick.selector;

/** What a selection offers, ranked: the first enabled action is the one the card preselects. Records the selection
 * cannot express are left out; records it nearly can are present and disabled with the measured reason. */
export function labelActions(picks: readonly SelectionDescription[], faces: readonly (LabelFace | null)[], datums: readonly LabelDatum[],
  outline: LanguageOutline | null, holes: readonly RecognizedHole[] = [], siblings: readonly LabelFace[] = [],
  /** Names the part already carries outside the source, such as the datums of an imported STEP file. */
  takenNames: readonly string[] = []): { actions: LabelAction[]; notice: string | null } {
  const result = offeredActions(picks, faces, datums, outline, holes, siblings, takenNames);
  // A face takes each requirement once: a second record of the same kind on the same target is a contradiction or a
  // duplicate, never what was meant. Datums are handled above with their letter.
  const records = pmiRecords(outline);
  const actions = result.actions.map(action => {
    if (action.reference) {
      const existing = records.find(r => r.kind === 'Reference' && sameItems(r.fields[action.reference!.form], action.reference!.selectors));
      return existing && !action.disabled ? { ...action, disabled: `${existing.name} already shows this ${action.reference.form === 'edge' ? 'edge' : 'size'}.` } : action;
    }
    if (action.disabled || action.record === 'Datum' || action.record === 'Note' || action.record === 'Recognize') return action;
    const existing = action.between
      ? records.find(r => r.kind === 'Distance' && sameFaces(r.fields.between, action.between!))
      : records.find(r => r.kind === action.record && r.target === action.target && (action.zone === 'Cylindrical') === /\bCylindrical\b/.test(r.fields.zone ?? ''));
    return existing ? { ...action, disabled: `${existing.name} already sets this ${action.record === 'HoleDiameter' ? 'diameter' : action.record.toLowerCase()}; edit it instead.` } : action;
  });
  // Faces usually take a requirement, so a reference to them is offered last; for an edge it is the point.
  const last = picks.every(p => p.topologyKind !== 'Edge');
  return { actions: last ? [...actions.filter(a => !a.reference), ...actions.filter(a => a.reference)] : actions, notice: result.notice };
}

/** The items of a written target: a bracketed list split at its top-level commas, or the one target. Selectors keep
 * their calls and quoted arguments. */
export function targetItems(written: string | null | undefined): string[] {
  const text = (written ?? '').trim();
  if (!text) return [];
  if (!text.startsWith('[') || !text.endsWith(']')) return [text];
  const items: string[] = [];
  let depth = 0, quoted = false, start = 1;
  for (let i = 1; i < text.length - 1; i++) {
    const c = text[i];
    if (c === '"' && text[i - 1] !== '\\') quoted = !quoted;
    else if (quoted) continue;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { items.push(text.slice(start, i).trim()); start = i + 1; }
  }
  items.push(text.slice(start, -1).trim());
  return items.filter(Boolean);
}

/** Whether a written `between: [...]` names the same two faces, in either order. */
function sameFaces(written: string | undefined, faces: readonly [string, string]) {
  const named = targetItems(written);
  return named.length === 2 && faces.every(f => named.includes(f));
}

const sameItems = (written: string | undefined, selectors: readonly string[]) => {
  const named = targetItems(written);
  return named.length === selectors.length && selectors.every(s => named.includes(s));
};
const referenceField = ({ form, selectors }: NonNullable<LabelAction['reference']>) =>
  `${form}: ${selectors.length === 1 ? selectors[0] : `[${selectors.join(', ')}]`}`;
const sizeText = (measure: string | null | undefined, value: number) => `${measure === 'diameter' ? 'Ø' : measure === 'radius' ? 'R' : ''}${value.toFixed(3)}`;
const referenceAction = (form: 'between' | 'target' | 'edge', selectors: readonly string[], measure: string, value: number | null): LabelAction => ({
  ...LABEL_DEFAULTS, id: 'reference', record: 'Reference', title: value == null ? 'Reference' : `Reference (${sizeText(measure, value)})`, disabled: null, target: null, tolerance: 'none',
  reference: { form, selectors }, nameStem: measure === 'diameter' ? 'RefDiameter' : measure === 'radius' ? 'RefRadius' : 'RefLength' });

/** The target a toleranced diameter needs for a cylinder named by its faces, or why it has none. */
function diameterTarget(selectors: readonly string[], holes: readonly RecognizedHole[]): { target: string } | { reason: string } {
  const recognized = holes.find(h => selectors.every(s => h.entities.some(e => s === `${h.body}.face("${e}")`)));
  if (recognized) return { target: holeTarget(recognized) };
  if (selectors.length > 1) return { reason: 'This hole is several faces: select it and choose Recognize first, so that the size names all of them.' };
  const native = nativeHoleOf(selectors[0]!);
  if (native || /^\w+\.face\("#\d+"\)$/.test(selectors[0]!)) return { target: native ?? selectors[0]! };
  return { reason: 'Only a hole can take a toleranced diameter here. For a boss, write Dimension with target: <name>.Diameter in Source.' };
}

/** The toleranced size for what a reference measures. A distance starts at the datum face when one end is a datum. */
function requirementFor(form: string, selectors: readonly string[], measured: number | null, holes: readonly RecognizedHole[], datums: readonly LabelDatum[]): LabelAction | { reason: string } {
  if (form === 'between' && selectors.length === 2) {
    const at = datums.find(d => selectors.includes(d.selector));
    const between = (at?.selector === selectors[1] ? [selectors[1]!, selectors[0]!] : [selectors[0]!, selectors[1]!]) as [string, string];
    return { ...LABEL_DEFAULTS, id: 'distance', record: 'Distance', title: `Distance${at ? ` from ${at.name}` : ''}${measured == null ? '' : ` ${measured.toFixed(3)}`}`, target: between[0], between, measured,
      tolerance: 'band', disabled: null, nameStem: 'Distance' };
  }
  if (form === 'target') {
    const found = diameterTarget(selectors, holes);
    return 'reason' in found ? found : { ...LABEL_DEFAULTS, id: 'diameter', record: 'HoleDiameter', title: `Diameter${measured == null ? '' : ` Ø${measured.toFixed(3)}`}`, target: found.target, measured,
      tolerance: 'band', fits: true, disabled: null, nameStem: 'Diameter' };
  }
  return { reason: 'This is the length or radius of an edge. Edges cannot be held to a size: label the faces beside it instead.' };
}

/** How a Reference record becomes a requirement: the toleranced record that takes its place, or why there is none.
 * `datum` is the datum one of its faces carries, which is when a shop can measure it from somewhere. */
export function promotion(record: LabelRecordEntry, measured: number | null, holes: readonly RecognizedHole[], datums: readonly LabelDatum[]):
  { readonly action: LabelAction | null; readonly datum: string | null; readonly reason: string | null } {
  const form = ['between', 'target', 'edge'].find(f => record.fields[f]) ?? 'edge';
  const selectors = targetItems(record.fields[form]);
  const found = requirementFor(form, selectors, measured, holes, datums);
  if ('reason' in found) return { action: null, datum: null, reason: found.reason };
  return { action: { ...found, replaces: { nodeId: record.nodeId, name: record.name } }, datum: datums.find(d => selectors.includes(d.selector))?.name ?? null, reason: null };
}

/** One edge: its reference dimension first, then the toleranced size of the faces it runs between. */
function edgeActions(pick: SelectionDescription, holes: readonly RecognizedHole[], datums: readonly LabelDatum[]): { actions: LabelAction[]; notice: string | null } {
  const edge = pick.reference;
  if (!edge?.form) return { actions: [], notice: edge?.reason ?? 'This edge cannot be labeled: select the faces it separates.' };
  const actions = [referenceAction(edge.form, edge.selectors, edge.measure ?? 'edge length', edge.valueMm)];
  const size = edge.form === 'edge' ? null : requirementFor(edge.form, edge.selectors, edge.valueMm, holes, datums);
  if (size && !('reason' in size)) actions.push(size);
  return { actions, notice: edge.form === 'edge' ? `${edge.reason ? `${edge.reason} ` : ''}It can be shown for reference only.` : null };
}

function offeredActions(picks: readonly SelectionDescription[], faces: readonly (LabelFace | null)[], datums: readonly LabelDatum[],
  outline: LanguageOutline | null, holes: readonly RecognizedHole[], siblings: readonly LabelFace[], takenNames: readonly string[]): { actions: LabelAction[]; notice: string | null } {
  const base = LABEL_DEFAULTS;
  if (picks.length === 0)
    return { actions: [PART_NOTE], notice: null };
  if (new Set(picks.map(p => p.occurrenceId)).size > 1) return { actions: [], notice: 'The selection spans parts. Labels apply to one part: select faces of one part.' };
  if (picks.length === 1 && picks[0]!.topologyKind === 'Edge') return edgeActions(picks[0]!, holes, datums);
  if (picks.some(p => p.topologyKind === 'Edge')) return { actions: [], notice: 'Select one edge, or faces only.' };
  const notImported = picks.find(p => !usable(p));
  if (notImported) return { actions: [], notice: `This face has no name a requirement can use${notImported.selectorReason ? `: ${notImported.selectorReason}` : ''}. Select a neighbouring face, or annotate it in Source.` };
  let kinds = faces.map(f => f?.surfaceKind ?? null);
  const datumOn = (selector: string) => datums.find(d => d.selector === selector);
  const relation = (a: LabelFace | null, b: LabelFace | null) => {
    if (!a?.direction || !b?.direction) return null;
    const angle = acuteAngle(a.direction, b.direction);
    return { angle, parallel: angle < RELATION_DEGREES, perpendicular: 90 - angle < RELATION_DEGREES };
  };
  /** Datum planes whose normal relates to a direction as asked (parallel normals for plane∥plane, or plane⊥axis). */
  const datumsWhere = (face: LabelFace | null, test: (r: NonNullable<ReturnType<typeof relation>>) => boolean) =>
    datums.filter(d => d.face?.surfaceKind === 'Plane' && d.selector !== face?.selector).filter(d => { const r = relation(face, d.face); return !!r && test(r); }).map(d => d.name);
  /** Datum axes (cylinder datums) whose axis relates to a direction as asked. */
  const axesWhere = (face: LabelFace | null, test: (r: NonNullable<ReturnType<typeof relation>>) => boolean) =>
    datums.filter(d => d.face?.surfaceKind === 'Cylinder' && d.selector !== face?.selector).filter(d => { const r = relation(face, d.face); return !!r && test(r); }).map(d => d.name);
  const angled = (r: NonNullable<ReturnType<typeof relation>>) => !r.parallel && !r.perpendicular;
  const all = datums.map(d => d.name);
  const AXIS_ZONES = ['Cylindrical', null] as const;
  const actions: LabelAction[] = [];
  const letter = nextDatumLetter(outline, takenNames);

  // Holes: faces of one cylinder are one hole, and a hole is labeled by its recognized name. A hole split into several
  // faces, or several holes, must be recognized first; a whole single-face cylinder can be labeled by its face as well.
  let holeTargetOf: string | null = null, holeFace: LabelFace | null = null, holeCount = 0, unit0Imported = true;
  if (kinds.includes('Cylinder') && kinds.every(k => k === 'Cylinder' || k === 'Plane') && kinds.filter(k => k === 'Plane').length <= 1) {
    const units = holeUnits(faces.filter((f): f is LabelFace => f?.surfaceKind === 'Cylinder'), holes, siblings);
    const fresh = units.filter(u => u.kind === 'cylinder');
    const recognizeAction = (title: string): LabelAction => ({ ...base, id: 'recognize', record: 'Recognize', title, target: null, tolerance: 'none', disabled: null,
      nameStem: fresh.length > 1 ? 'Hole' : 'Bore', recognize: { body: fresh[0]!.body, holes: fresh.map(u => u.kind === 'cylinder' ? u.selectors : []) } });
    const plain = units.length === 1 && fresh.length === 1 && fresh[0]!.kind === 'cylinder' && fresh[0]!.selectors.length === 1;
    if (fresh.length && !plain) {
      const split = fresh.length === 1 && fresh[0]!.kind === 'cylinder' ? fresh[0]!.selectors.length : 0;
      return { actions: [recognizeAction(fresh.length > 1 ? `Recognize ${fresh.length} holes` : `Recognize hole (${split} faces)`)],
        notice: fresh.length > 1 || units.length > 1 ? 'Name each hole first; a requirement on several holes lists them by name.'
          : 'The exporting system split this hole into several faces. Name it as one hole first.' };
    }
    if (units.length > 1 && kinds.includes('Plane')) return { actions: [], notice: 'Select one hole with a face, or several holes alone.' };
    if (units.length > 1) {
      // A quantity callout: alike holes, one requirement. Patterns are not inferred; the holes are listed.
      const diameters = units.map(u => u.diameterMm ?? NaN);
      const alike = diameters.every(d => Math.abs(d - diameters[0]!) <= 1e-4);
      const names = units.map(u => unitName(u) ?? '');
      const target = `[${names.join(', ')}]`, n = units.length;
      const differ = alike ? null : `The holes differ in diameter (${[...new Set(diameters.map(d => d.toFixed(3)))].join(', ')}): a ${n}X callout names alike holes.`;
      actions.push({ ...base, id: 'diameter', record: 'HoleDiameter', title: `${n}X Ø${diameters[0]!.toFixed(3)}`, target, measured: diameters[0]!, quantity: n,
        tolerance: 'band', fits: true, disabled: differ, nameStem: 'Diameter' });
      actions.push({ ...base, id: 'position', record: 'Position', title: `${n}X Position`, target, quantity: n, zone: 'Cylindrical', zones: AXIS_ZONES, datums: 'required', modifiers: true,
        defaultDatums: all.slice(0, 3), allowedDatums: all,
        disabled: differ ?? (all.length ? null : 'Position needs datums: select the faces that locate these holes and make them datums.'), nameStem: 'Position' });
      return { actions, notice: null };
    }
    const unit = units[0]!;
    holeTargetOf = unitTarget(unit);
    unit0Imported = unit.kind !== 'native';
    holeFace = unit.face; holeCount = 1;
    if (unit.kind === 'cylinder') actions.push(recognizeAction('Recognize as hole'));
    // Faces of the same hole picked twice count once.
    if (!kinds.includes('Plane')) kinds = ['Cylinder'];
  }

  if (picks.length === 1 && kinds[0] === 'Plane') {
    const face = faces[0]!, selector = picks[0]!.selector!;
    const existing = datumOn(selector);
    actions.push({ ...base, id: 'datum', record: 'Datum', title: existing ? `Datum (this face is ${existing.name})` : `Datum ${letter ?? ''}`.trim(), target: selector, tolerance: 'none',
      disabled: existing ? `This face is already datum ${existing.name}.` : letter ? null : 'Every datum letter is in use.', nameStem: letter ?? 'Datum' });
    const parallel = datumsWhere(face, r => r.parallel), perpendicular = datumsWhere(face, r => r.perpendicular);
    // A location from a parallel datum plane: what an inspector measures from the datum.
    for (const name of parallel.slice(0, 1)) {
      const datum = datums.find(d => d.name === name)!;
      const measured = planeDistance(datum.face, face);
      if (measured != null && measured > 1e-6) actions.push({ ...base, id: 'distance', record: 'Distance', title: `Distance from ${name} ${measured.toFixed(3)}`, target: selector,
        between: [datum.selector, selector], measured, tolerance: 'band', disabled: null, nameStem: 'Distance' });
    }
    actions.push({ ...base, id: 'flatness', record: 'Flatness', title: 'Flatness', target: selector, disabled: null, nameStem: 'Flatness' });
    const none = datums.filter(d => d.selector !== selector).length === 0;
    actions.push({ ...base, id: 'parallelism', record: 'Parallelism', title: parallel.length ? `Parallelism to ${parallel[0]}` : 'Parallelism to a datum', target: selector,
      datums: 'required', defaultDatums: parallel.slice(0, 1), allowedDatums: all.filter(n => n !== existing?.name),
      disabled: none ? 'Declare a datum first: select its face and choose Datum.' : parallel.length ? null : 'No datum plane is parallel to this face.', nameStem: 'Parallelism' });
    actions.push({ ...base, id: 'perpendicularity', record: 'Perpendicularity', title: perpendicular.length ? `Perpendicularity to ${perpendicular[0]}` : 'Perpendicularity to a datum', target: selector,
      datums: 'required', defaultDatums: perpendicular.slice(0, 1), allowedDatums: all.filter(n => n !== existing?.name),
      disabled: none ? 'Declare a datum first: select its face and choose Datum.' : perpendicular.length ? null : 'No datum plane is perpendicular to this face.', nameStem: 'Perpendicularity' });
    const tilted = datumsWhere(face, angled), others = all.filter(n => n !== existing?.name);
    actions.push({ ...base, id: 'angularity', record: 'Angularity', title: tilted.length ? `Angularity to ${tilted[0]}` : 'Angularity to a datum', target: selector,
      datums: 'required', defaultDatums: tilted.slice(0, 1), allowedDatums: others, nameStem: 'Angularity',
      disabled: none ? 'Declare a datum first: select its face and choose Datum.' : tilted.length ? null : 'No datum plane is at an angle to this face: use parallelism or perpendicularity.' });
    // The relation that holds goes first.
    const at = actions.findIndex(a => a.id === 'parallelism');
    if (perpendicular.length && !parallel.length) actions.splice(at, 2, actions[at + 1]!, actions[at]!);
    if (tilted.length && !parallel.length && !perpendicular.length) actions.splice(at, 0, actions.pop()!);
    actions.push({ ...base, id: 'surface-profile', record: 'SurfaceProfile', title: 'Surface profile', target: selector, datums: 'optional',
      defaultDatums: [], allowedDatums: others, disabled: null, nameStem: 'Profile' });
    actions.push({ ...base, id: 'line-profile', record: 'LineProfile', title: 'Line profile', target: selector, datums: 'optional',
      defaultDatums: [], allowedDatums: others, disabled: null, nameStem: 'LineProfile' });
    actions.push({ ...base, id: 'straightness', record: 'Straightness', title: 'Straightness of line elements', target: selector, disabled: null, nameStem: 'Straightness' });
    // Face runout: the face turns about a datum axis square to it.
    const axes = axesWhere(face, r => r.parallel);
    for (const [id, record, title] of [['circular-runout', 'CircularRunout', 'Circular runout'], ['total-runout', 'TotalRunout', 'Total runout']] as const)
      actions.push({ ...base, id, record, title: axes.length ? `${title} about ${axes[0]}` : title, target: selector, datums: 'required',
        defaultDatums: axes.slice(0, 1), allowedDatums: others, nameStem: record,
        disabled: axes.length ? null : 'Runout is measured about a datum axis square to this face: make that axis a datum first.' });
  } else if (holeCount === 1 && kinds.length === 1) {
    const face = holeFace!, selector = holeTargetOf!;
    const measured = face.diameterMm ?? null;
    actions.push({ ...base, id: 'diameter', record: 'HoleDiameter', title: measured ? `Diameter Ø${measured.toFixed(3)}` : 'Diameter', target: selector, measured,
      tolerance: 'band', fits: true, disabled: measured ? null : 'The cylinder diameter is not available from the build.', nameStem: 'Diameter' });
    const recognized = holes.find(h => holeTarget(h) === selector);
    const walls = recognized ? recognized.entities.map(e => `${recognized.body}.face("${e}")`) : picks.map(p => p.selector!);
    if (measured) actions.push(referenceAction('target', walls, 'diameter', measured));
    const square = datumsWhere(face, r => r.parallel);
    actions.push({ ...base, id: 'position', record: 'Position', title: 'Position', target: selector, zone: 'Cylindrical', zones: AXIS_ZONES, datums: 'required', modifiers: true,
      defaultDatums: [...square.slice(0, 1), ...all.filter(n => !square.includes(n))].slice(0, 3), allowedDatums: all,
      disabled: all.length ? null : 'Position needs datums: select the faces that locate this hole and make them datums.', nameStem: 'Position' });
    actions.push({ ...base, id: 'axis-perpendicularity', record: 'Perpendicularity', title: square.length ? `Axis perpendicularity to ${square[0]}` : 'Axis perpendicularity', target: selector,
      zone: 'Cylindrical', zones: AXIS_ZONES, modifiers: true, datums: 'required', defaultDatums: square.slice(0, 1), allowedDatums: all,
      disabled: square.length ? null : all.length ? 'No datum plane is perpendicular to this axis.' : 'Declare a datum plane perpendicular to this axis first.', nameStem: 'AxisPerpendicularity' });
    const alongside = datumsWhere(face, r => r.perpendicular), tilted = datumsWhere(face, angled);
    actions.push({ ...base, id: 'axis-parallelism', record: 'Parallelism', title: alongside.length ? `Axis parallelism to ${alongside[0]}` : 'Axis parallelism', target: selector,
      zone: 'Cylindrical', zones: AXIS_ZONES, modifiers: true, datums: 'required', defaultDatums: alongside.slice(0, 1), allowedDatums: all, nameStem: 'AxisParallelism',
      disabled: alongside.length ? null : all.length ? 'No datum plane runs along this axis.' : 'Declare a datum plane along this axis first.' });
    actions.push({ ...base, id: 'axis-angularity', record: 'Angularity', title: tilted.length ? `Axis angularity to ${tilted[0]}` : 'Axis angularity', target: selector,
      zone: 'Cylindrical', zones: AXIS_ZONES, modifiers: true, datums: 'required', defaultDatums: tilted.slice(0, 1), allowedDatums: all, nameStem: 'AxisAngularity',
      disabled: tilted.length ? null : 'No datum plane is at an angle to this axis.' });
    actions.push({ ...base, id: 'cylindricity', record: 'Cylindricity', title: 'Cylindricity', target: selector, disabled: null, nameStem: 'Cylindricity' });
    actions.push({ ...base, id: 'roundness', record: 'Roundness', title: 'Roundness', target: selector, disabled: null, nameStem: 'Roundness' });
    actions.push({ ...base, id: 'axis-straightness', record: 'Straightness', title: 'Axis straightness', target: selector, zone: 'Cylindrical', zones: AXIS_ZONES, modifiers: true,
      disabled: null, nameStem: 'Straightness' });
    // Runout of a diameter about a datum axis on the same line (another diameter of the part).
    const coaxial = axesWhere(face, r => r.parallel).filter(n => datums.find(d => d.name === n)?.face?.axisPoint && face.axisPoint && sameLine(face, datums.find(d => d.name === n)!.face!));
    for (const [id, record, title] of [['circular-runout', 'CircularRunout', 'Circular runout'], ['total-runout', 'TotalRunout', 'Total runout']] as const)
      actions.push({ ...base, id, record, title: coaxial.length ? `${title} about ${coaxial[0]}` : title, target: selector, datums: 'required',
        defaultDatums: coaxial.slice(0, 1), allowedDatums: all, nameStem: record,
        disabled: coaxial.length ? null : 'Runout is measured about a datum axis on this axis: make another diameter on it a datum first.' });
    actions.push({ ...base, id: 'surface-profile', record: 'SurfaceProfile', title: 'Surface profile', target: selector, datums: 'optional',
      defaultDatums: [], allowedDatums: all, disabled: null, nameStem: 'Profile' });
    const existing = datumOn(selector);
    // A datum axis is declared on an imported cylinder face itself; a native hole wall is not a datum feature.
    if (!selector.includes('.region(') && unit0Imported) actions.push({ ...base, id: 'datum', record: 'Datum', title: existing ? `Datum axis (this axis is ${existing.name})` : `Datum axis ${letter ?? ''}`.trim(), target: selector, tolerance: 'none',
      disabled: existing ? `This axis is already datum ${existing.name}.` : letter ? null : 'Every datum letter is in use.', nameStem: letter ?? 'Datum' });
    // Recognizing goes last when the face can be labeled as it is.
    const recognize = actions.findIndex(a => a.id === 'recognize');
    if (recognize >= 0) actions.push(actions.splice(recognize, 1)[0]!);
  } else if (picks.length === 2 && kinds.every(k => k === 'Plane')) {
    const [a, b] = faces, r = relation(a!, b!);
    const [sa, sb] = [picks[0]!.selector!, picks[1]!.selector!];
    const datumB = datumOn(sb);
    const newDatum = datumB ? null : letter ? { selector: sb, letter } : null;
    const refs = datumB ? [datumB.name] : newDatum ? [newDatum.letter] : [];
    const noLetter = !datumB && !letter ? 'Every datum letter is in use.' : null;
    const angle = r ? `${r.angle.toFixed(3)}°` : 'unknown';
    const measured = planeDistance(a!, b!);
    actions.push({ ...base, id: 'distance', record: 'Distance', title: measured != null ? `Distance ${measured.toFixed(3)}` : 'Distance', target: sa, between: [sa, sb],
      measured, tolerance: 'band', nameStem: 'Distance',
      disabled: measured == null ? `The faces are ${angle} apart: a distance needs parallel faces. Pick an opposite face or choose the matching orientation tolerance.`
        : measured < 1e-6 ? 'The faces are on the same plane. Pick an opposite face to measure a thickness.' : null });
    if (measured != null && measured >= 1e-6) actions.push(referenceAction('between', [sa, sb], 'distance', measured));
    actions.push({ ...base, id: 'parallelism', record: 'Parallelism', title: `Parallelism to ${refs[0] ?? 'the second face'}`, target: sa, datums: 'required',
      defaultDatums: refs, allowedDatums: [...new Set([...refs, ...all])], newDatum, nameStem: 'Parallelism',
      disabled: noLetter ?? (r?.parallel ? null : `The faces are ${angle} apart, not parallel.`) });
    actions.push({ ...base, id: 'perpendicularity', record: 'Perpendicularity', title: `Perpendicularity to ${refs[0] ?? 'the second face'}`, target: sa, datums: 'required',
      defaultDatums: refs, allowedDatums: [...new Set([...refs, ...all])], newDatum, nameStem: 'Perpendicularity',
      disabled: noLetter ?? (r?.perpendicular ? null : `The faces are ${angle} apart, not perpendicular.`) });
    actions.push({ ...base, id: 'angularity', record: 'Angularity', title: `Angularity to ${refs[0] ?? 'the second face'}`, target: sa, datums: 'required',
      defaultDatums: refs, allowedDatums: [...new Set([...refs, ...all])], newDatum, nameStem: 'Angularity',
      disabled: noLetter ?? (r && angled(r) ? null : `The faces are ${angle} apart: use ${r?.parallel ? 'parallelism' : 'perpendicularity'}.`) });
    // The relation that holds goes first after the distance.
    if (r?.perpendicular) actions.push(actions.splice(1, 1)[0]!); // perpendicularity before parallelism (no reference: not parallel)
    else if (r && angled(r)) actions.splice(1, 0, actions.pop()!);
  } else if (holeCount === 1 && kinds.includes('Plane')) {
    const plane = kinds.indexOf('Plane');
    const r = relation(holeFace, faces[plane]!);
    const sp = picks[plane]!.selector!, sh = holeTargetOf!;
    const datum = datumOn(sp);
    const newDatum = datum ? null : letter ? { selector: sp, letter } : null;
    const refs = datum ? [datum.name] : newDatum ? [newDatum.letter] : [];
    const square = !!r?.parallel; // the plane's normal runs along the axis
    actions.push({ ...base, id: 'axis-perpendicularity', record: 'Perpendicularity', title: `Axis perpendicularity to ${refs[0] ?? 'the face'}`, target: sh, zone: 'Cylindrical',
      datums: 'required', defaultDatums: refs, allowedDatums: [...new Set([...refs, ...all])], newDatum, nameStem: 'AxisPerpendicularity',
      disabled: !refs.length ? 'Every datum letter is in use.' : square ? null : `The face is not perpendicular to the axis (${r ? (90 - r.angle).toFixed(3) : '?'}° off).` });
    actions.push({ ...base, id: 'axis-parallelism', record: 'Parallelism', title: `Axis parallelism to ${refs[0] ?? 'the face'}`, target: sh, zone: 'Cylindrical', zones: AXIS_ZONES, modifiers: true,
      datums: 'required', defaultDatums: refs, allowedDatums: [...new Set([...refs, ...all])], newDatum, nameStem: 'AxisParallelism',
      disabled: !refs.length ? 'Every datum letter is in use.' : r?.perpendicular ? null : 'The face does not run along the axis.' });
    if (r?.perpendicular) actions.unshift(actions.pop()!);
    actions.push({ ...base, id: 'position', record: 'Position', title: `Position to ${refs[0] ?? 'the face'}`, target: sh, zone: 'Cylindrical', zones: AXIS_ZONES, datums: 'required', modifiers: true,
      defaultDatums: refs, allowedDatums: [...new Set([...refs, ...all])], newDatum, nameStem: 'Position', disabled: refs.length ? null : 'Every datum letter is in use.' });
    const recognize = actions.findIndex(a => a.id === 'recognize');
    if (recognize >= 0) actions.push(actions.splice(recognize, 1)[0]!);
  } else {
    return { actions: [], notice: picks.length > 2 ? 'Select one or two faces to label.' : 'Choose a planar face or a hole wall to add a geometric label.' };
  }
  return { actions, notice: null };
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const mm = (value: number) => `${Number(value.toFixed(6))}mm`;

export function checkNoteText(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return 'Enter the note text.';
  if (/[\u0000-\u001f\u007f-\u009f]/.test(trimmed)) return 'Keep the note on one line. Use a separate note for each line.';
  return null;
}

/** What is wrong with the values (blocks Apply) and what is suspicious (needs confirmation). */
export function checkValues(action: LabelAction, values: LabelValues, outline: LanguageOutline | null): { errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = [];
  const taken = new Set((outline?.nodes ?? []).filter(n => n.id !== action.replaces?.nodeId).map(n => n.name).filter(Boolean));
  const names = [...recognizeNames(action, values), ...(action.newDatum ? [values.newDatumName ?? action.newDatum.letter] : [])];
  for (const name of names) {
    if (!NAME.test(name)) errors.push(`"${name}" is not a name: start with a letter or underscore, then letters, digits or underscores.`);
    else if (taken.has(name)) errors.push(`The name ${name} is already used.`);
  }
  if (names.length === 2 && names[0] === names[1]) errors.push('The record and the new datum need different names.');
  if (action.tolerance === 'band') {
    const { nominal, plus, minus } = values;
    if (!Number.isFinite(nominal) || !(nominal! > 0)) errors.push('Enter a positive nominal in millimetres.');
    if (!Number.isFinite(plus) || !Number.isFinite(minus) || !(plus! >= 0) || !(minus! >= 0)) errors.push('Enter an upper and lower allowance of zero or more.');
    else if (plus === 0 && minus === 0) errors.push('Make at least one allowance greater than zero.');
    if (errors.length === 0 && action.measured != null && (action.measured > nominal! + plus! + 1e-9 || action.measured < nominal! - minus! - 1e-9))
      warnings.push(`The model measures ${action.measured.toFixed(4)} mm, outside ${nominal} +${plus}/−${minus}: the part does not meet its own requirement.`);
  }
  if (action.tolerance === 'zone' && (!Number.isFinite(values.tolerance) || !(values.tolerance! > 0))) errors.push('Enter a positive tolerance in millimetres.');
  if (action.datums !== 'none') {
    const refs = values.datumRefs ?? [];
    if (refs.length === 0 && action.datums === 'required') errors.push('Choose at least one datum reference.');
    if (new Set(refs).size !== refs.length) errors.push('A datum can be referenced once.');
    if (refs.length > 3) errors.push('At most three datum references.');
    for (const ref of refs) if (!action.allowedDatums.includes(ref) && ref !== (values.newDatumName ?? action.newDatum?.letter)) errors.push(`${ref} is not a declared datum.`);
    if (action.newDatum && !refs.includes(values.newDatumName ?? action.newDatum.letter)) errors.push('The second face becomes a datum only to be referenced: keep it in the datum references.');
  }
  if (action.record === 'Note') {
    const problem = checkNoteText(values.text ?? '');
    if (problem) errors.push(problem);
  }
  if (values.extraModifiers?.includes('CommonZone') && !(action.quantity! > 1)) errors.push('A common zone joins several features: list them in one requirement.');
  return { errors, warnings };
}

/** The names Recognize gives its holes: the name itself for one hole, numbered for several. */
export function recognizeNames(action: LabelAction, values: LabelValues) {
  const count = action.recognize?.holes.length ?? 1;
  return count > 1 ? Array.from({ length: count }, (_, i) => `${values.name}${i + 1}`) : [values.name];
}

/** The declarations Apply writes, in order. */
export function emitDeclarations(action: LabelAction, values: LabelValues): string[] {
  const out: string[] = [];
  const newDatum = action.newDatum ? values.newDatumName ?? action.newDatum.letter : null;
  if (action.newDatum) out.push(`Datum ${newDatum} { target: ${action.newDatum.selector} }`);
  const refs = values.datumRefs?.length ? ` datumRefs: [${values.datumRefs.join(', ')}]` : '';
  const chosenZone = values.zone !== undefined ? values.zone : action.zone;
  const zone = chosenZone ? ` zone: ${chosenZone}` : '';
  const material = action.modifiers ? values.material ?? (values.maximumMaterial ? 'MaximumMaterial' : null) : null;
  const listed = [...(material ? [material] : []), ...(values.extraModifiers ?? [])];
  const modifiers = listed.length ? ` modifiers: [${listed.join(', ')}]` : '';
  switch (action.record) {
    case 'Recognize': {
      const names = recognizeNames(action, values);
      action.recognize!.holes.forEach((selectors, i) => out.push(`Region ${names[i]} { kind: HoleShaft stepFaceEntities: [${selectors.map(s => JSON.stringify(s.match(/"(#\d+)"/)?.[1] ?? s)).join(', ')}] }`));
      break;
    }
    case 'Reference': out.push(`Reference ${values.name} { ${referenceField(action.reference!)} }`); break;
    case 'Datum': out.push(`Datum ${values.name} { target: ${action.target} }`); break;
    case 'Note': out.push(`Note ${values.name} { text: ${JSON.stringify(values.text!.trim())} }`); break;
    case 'Distance': out.push(`Distance ${values.name} { between: [${action.between!.join(', ')}] value: ${mm(values.nominal!)} tolerance: PlusMinus(${mm(values.plus!)}, ${mm(values.minus!)}) }`); break;
    case 'HoleDiameter': out.push(`HoleDiameter ${values.name} { target: ${action.target} value: ${mm(values.nominal!)} tolerance: PlusMinus(${mm(values.plus!)}, ${mm(values.minus!)}) }`); break;
    default: out.push(`${action.record} ${values.name} { target: ${action.target} tolerance: ${mm(values.tolerance!)}${zone}${refs}${modifiers} }`);
  }
  return out;
}

/** The edit an action makes: its declarations, in place of the record it replaces. */
export function actionOperations(outline: LanguageOutline | null, action: LabelAction, values: LabelValues): LanguageEditOperation[] {
  const written = labelOperations(outline, emitDeclarations(action, values), action.recognize?.body);
  return action.replaces ? [{ kind: 'removeDeclaration', node: action.replaces.nodeId }, ...written] : written;
}

/** The edit that writes the declarations into the model's `Pmi` block, creating the block when there is none. */
export function labelOperations(outline: LanguageOutline | null, declarations: readonly string[], recognizeBody?: string): LanguageEditOperation[] {
  if (recognizeBody) {
    // Recognized holes live in the body's Recognize block, beside the import.
    const block = outline?.nodes.find(n => n.kind === 'Recognize' && n.name === recognizeBody);
    if (block) return declarations.map(source => ({ kind: 'insertDeclaration', parent: block.id, source }));
    const imported = outline?.nodes.find(n => n.kind === 'InlineStep' && n.name === recognizeBody);
    return [{ kind: 'insertDeclaration', parent: imported?.parentId ?? bodyParent(outline, null), ...(imported ? { after: imported.id } : {}), source: `Recognize ${recognizeBody} {\n${declarations.map(d => `    ${d}`).join('\n')}\n}` }];
  }
  const pmi = outline?.nodes.find(n => n.kind === 'Pmi');
  if (pmi) return declarations.map(source => ({ kind: 'insertDeclaration', parent: pmi.id, source }));
  return [{ kind: 'insertDeclaration', parent: bodyParent(outline, null), source: `Pmi {\n${declarations.map(d => `    ${d}`).join('\n')}\n}` }];
}
