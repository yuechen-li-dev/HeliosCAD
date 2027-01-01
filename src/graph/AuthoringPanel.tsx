import { useEffect, useRef, useState } from 'react';
import type { Diagnostic, EdgeFinishRange, LanguageEdit, LanguageEditOperation, LanguageOutline, ModelSession, OutlineNode, PaletteItem, SelectionDescription, SemanticSchema } from '@aetheris/cad';
import type { CadRuntime } from '../sdk/CadRuntime';
import { hostProfile, placementAxes, placementValue, resolveCenter, type PlacementMode } from './holeIntent';
import { FieldRow, FieldSet } from './NodeInspector';
import { formatNumber, parseQuantity, spliceField } from './fieldEdit';
import { PatternEditor } from './PatternEditor';
import { bodyParent, featureTarget, paletteOperation, uniqueName } from './graphAuthoring';
import { jointOperations, type AssemblyGraph, type AssemblyEnd } from './assemblyGraph';
import { constrainCenter, localPoint, worldPoint, type PlacementActions, type PlacementGuide } from '../viewport/featurePlacement';
import { geometryOnly, importedFinishPrerequisites, type ImportedFinishTarget } from './importedEdgeFinish';
import { edgePreviewAdvice, pickedRimFace, importedFinishAdvice } from './edgePreviewAdvice';
import { holeFieldLabel, holePlacementProblem, holePreviewAdvice, isHoleTool, sideDrillLimit } from './holeAuthoring';

import { StepPrismPanel, type PrismTarget } from './StepPrismPanel';
import { type FaceTarget, StepFaceOffsetPanel, StepOffsetPanel, type OffsetTarget } from './StepOffsetPanel';
import type { OffsetControl } from '../viewport/offsetControl';
import { StepHolePatternPanel, type HolePatternTarget } from './StepHolePatternPanel';
import { StepFinishPanel, type FinishTarget } from './StepFinishPanel';
import { StepHolePanel, type StepHoleTarget } from './StepHolePanel';

export type AuthoringAction = { kind: 'base' | 'patternEditor' | 'pattern' | 'extrude' | 'pocket' | 'placement' | 'mate'; item?: never; baseId?: string }
  | { kind: 'holePattern'; item?: never; target: HolePatternTarget }
  | { kind: 'finishEdit'; item?: never; target: FinishTarget }
  | { kind: 'prism'; item?: never; target: PrismTarget }
  | { kind: 'offset'; item?: never; target: OffsetTarget }
  | { kind: 'faceOffset'; item?: never; target: FaceTarget }
  | { kind: 'feature'; item: PaletteItem; stepHole?: StepHoleTarget; edge?: SelectionDescription; importedFinish?: ImportedFinishTarget;
      /** A finish whose target is a named Firmament Selection (`leftBore.Entry`): the panel sizes it and nothing else. */
      selection?: { readonly name: string; readonly reference: string } };
export interface PendingAuthoring { action: AuthoringAction; node: string | null; revision: number; mate?: { kind: string; a: AssemblyEnd; b: AssemblyEnd; existing?: string } }

interface Props {
  pending: PendingAuthoring; source: string; sourceName: string; outline: LanguageOutline; palette: readonly PaletteItem[];
  schema?: SemanticSchema | null;
  runtime: CadRuntime; assembly: AssemblyGraph | null; jointKinds: readonly string[]; selection: SelectionDescription | null;
  documents: Readonly<Record<string, string>>; root: string; onCancel(): void; onSketch(): void;
  onPreview(model: ModelSession | null): void; onApply(edit: LanguageEdit, label: string): void;
  onInspect?(node: string): void;
  placementRef?: React.MutableRefObject<PlacementActions | null>;
  onOffset?(control: OffsetControl | null): void;
  onPlacementGuide?(guide: PlacementGuide | null): void;
  /** For a single-edge finish: the sizes the runtime's trial builds found, once known. */
  edgeRange?: { readonly edge: string; readonly range: EdgeFinishRange | null; readonly error?: string } | null;
}

/** The size a single-edge finish's range allows, as text; null while unknown. */
export function edgeRangeText(range: EdgeFinishRange | null | undefined): string | null {
  if (range?.minimumMm == null || range.maximumMm == null) return null;
  return range.maximumIsSearchLimit ? `${range.minimumMm} mm or more` : `${range.minimumMm} mm to ${range.maximumMm} mm`;
}

/** Why a size is outside the edge's range, or null when it is inside (or the range is unknown). */
export function edgeSizeProblem(size: number, range: EdgeFinishRange | null | undefined, field: string, what = 'This edge'): string | null {
  // A size of zero or less keeps the compiler's own message.
  if (!Number.isFinite(size) || size <= 0 || range?.minimumMm == null || range.maximumMm == null) return null;
  if (size < range.minimumMm || !range.maximumIsSearchLimit && size > range.maximumMm)
    return `${what} builds with a ${field} of ${edgeRangeText(range)}. Set ${field} inside that range.`;
  return null;
}

const titles = { holePattern: 'Edit hole pattern', finishEdit: 'Edit edge finish', prism: 'Resize feature', offset: 'Move face', faceOffset: 'Move face', base: 'Choose base shape', feature: 'Place feature', pattern: 'Grid a seed hole', patternEditor: 'Edit Patterns', extrude: 'Extrude a profile', pocket: 'Create pocket', placement: 'Place component', mate: 'Add mate' };

/** A pending transaction. Only Preview compiles; only Apply changes the source.
 * The compiler owns every structural operation and geometry admission. */
export type AuthoringProps = Props;

export function AuthoringPanel(props: Props) {
  const action = props.pending.action;
  if (action.kind === 'holePattern') return <StepHolePatternPanel {...props} target={action.target} />;
  if (action.kind === 'finishEdit') return <StepFinishPanel {...props} target={action.target} />;
  if (action.kind === 'prism') return <StepPrismPanel {...props} target={action.target} />;
  if (action.kind === 'offset') return <StepOffsetPanel {...props} target={action.target} />;
  if (action.kind === 'faceOffset') return <StepFaceOffsetPanel {...props} target={action.target} />;
  if (action.kind === 'feature' && action.stepHole) return <StepHolePanel {...props} target={action.stepHole} />;
  return <StandardAuthoringPanel {...props} />;
}

function StandardAuthoringPanel(props: Props) {
  const { pending, outline, palette, source, sourceName, runtime, assembly } = props;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);
  const selected = outline.nodes.find(n => n.id === pending.node);
  const edge = pending.action.kind === 'feature' ? pending.action.edge : undefined;
  const singleEdge = edge !== undefined;
  const importedFinish = pending.action.kind === 'feature' ? pending.action.importedFinish : undefined;
  const namedTarget = pending.action.kind === 'feature' ? pending.action.selection : undefined;
  const importedBody = importedFinish && outline.nodes.find(node => node.id === importedFinish.body);
  const [excludeSourceAnnotations, setExcludeSourceAnnotations] = useState(() => geometryOnly(importedBody));
  const featureKind = pending.action.kind === 'feature' ? pending.action.item.id : null;
  const rimFinish = !importedFinish && !singleEdge && (featureKind === 'fillet' || featureKind === 'chamfer');
  const target = featureTarget(outline, pending.node);
  const bodies = outline.nodes.filter(n => ['Box', 'Cylinder', 'Extrude', 'Compose', 'Sphere', 'Ellipsoid', 'Polyhedron'].includes(n.kind)
    && !n.occurrence && outline.nodes.some(p => p.id === n.parentId && ['Model', 'Struct'].includes(p.kind)));
  const profiles = outline.nodes.filter(n => n.kind === 'Profile' && !n.occurrence);
  const seeds = outline.nodes.filter(n => n.kind === 'Hole' && outline.nodes.some(p => p.id === n.parentId && p.kind === 'Modify'));
  const bases = palette.filter(item => item.placement === 'model' && item.requiresEmptyModel);
  const [body, setBody] = useState(edge?.edgeFinish ? bodies.find(n => n.name === edge.edgeFinish!.body)?.id ?? '' : 'body' in target ? target.body.id : bodies[0]?.id ?? '');
  const rimBody = rimFinish ? bodies.find(node => node.id === body) : undefined;
  const [base, setBase] = useState((pending.action.kind === 'base' ? pending.action.baseId : undefined) ?? bases.find(b => b.id === selected?.kind.toLowerCase())?.id ?? bases[0]?.id ?? 'box');
  const [seed, setSeed] = useState(selected?.kind === 'Hole' ? selected.id : seeds[0]?.id ?? '');
  const [profile, setProfile] = useState(selected?.kind === 'Profile' ? selected.id : profiles[0]?.id ?? '');
  const selectedProfile = profiles.find(p => p.id === profile);
  const extrusion = outline.nodes.find(n => n.kind === 'Extrude' && n.parentId === selectedProfile?.parentId
    && n.fields.some(f => f.name.toLowerCase() === 'profile' && f.text === selectedProfile?.name));
  const endField = extrusion?.fields.find(f => f.name.toLowerCase() === 'to');
  const startField = extrusion?.fields.find(f => f.name.toLowerCase() === 'from');
  const [extrusionEnd, setExtrusionEnd] = useState(endField?.text ?? '8mm');
  useEffect(() => setExtrusionEnd(endField?.text ?? '8mm'), [profile, endField]);
  const [pocketShape, setPocketShape] = useState(selected?.kind === 'Profile' ? 'existing' : 'Circle2');
  const [name, setName] = useState(uniqueName(pending.action.kind === 'pattern' ? 'Copies' : pending.action.kind === 'pocket' ? 'Recess' : pending.action.kind === 'feature' ? pending.action.item.nameStem : 'Body', outline));
  const [numbers, setNumbers] = useState({ columns: '2', rows: '1', pitchX: '10', pitchY: '10', depth: '2', x: '0', y: '0', width: '20', length: '12', diameter: '10' });
  const [draft, setDraft] = useState(pending.action.kind === 'feature' ? pending.action.item.source : '');
  const [draftNode, setDraftNode] = useState<OutlineNode | null>(null);
  const [draftReset, setDraftReset] = useState(0);
  const fieldDraft = useRef<{ read(): { field: string; value: string }[] | null }>(null);
  // Both base and feature dialogs project the compiler's outline; no UI field schema.
  useEffect(() => {
    if (pending.action.kind !== 'base') return;
    const original = bodies.find(n => n.id === body);
    setDraft(original?.kind.toLowerCase() === base ? source.slice(original.span.start, original.span.start + original.span.length)
      : bases.find(item => item.id === base)?.source ?? '');
  }, [base, body, source, palette]);
  const parts = assembly?.parts.filter(p => p.kind !== 'ground') ?? [];
  const [part, setPart] = useState(parts.find(p => p.id === selected?.id)?.id ?? parts.find(p => !p.anchored)?.id ?? parts[0]?.id ?? '');
  const placementNode = outline.nodes.find(n => n.parentId === part && n.kind === 'Placement');
  const controls = placementNode?.placementControls;
  const driver = assembly?.joints.find(j => j.a?.part === part || j.b?.part === part);
  const placementReason = parts.find(p => p.id === part)?.anchored ? 'This component is anchored. Change the anchor to move it.'
    : driver ? `This component is positioned by mate ${driver.name}. Edit that relationship instead of adding another placement authority.` : controls?.readOnlyReason;
  const [translation, setTranslation] = useState(['0', '0', '0']);
  const [axis, setAxis] = useState<'X' | 'Y' | 'Z'>('Z');
  const [angle, setAngle] = useState('0');
  useEffect(() => {
    setTranslation(controls?.translationMm.map(String) ?? ['0', '0', '0']);
    setAxis((controls?.axis as 'X' | 'Y' | 'Z') ?? 'Z'); setAngle(String(controls?.angleDegrees ?? 0));
  }, [part, controls]);
  const ends = assembly?.parts.flatMap(p => p.ports.map(port => ({ part: p.id, port: port.key, label: `${p.name}.${port.key}` }))) ?? [];
  const [a, setA] = useState(pending.mate ? JSON.stringify(pending.mate.a) : '');
  const [b, setB] = useState(pending.mate ? JSON.stringify(pending.mate.b) : '');
  const [jointKind, setJointKind] = useState(pending.mate?.kind ?? 'Fixed');
  const [state, setState] = useState<'editing' | 'preparing' | 'previewed' | 'failed'>('editing');
  const [diagnostics, setDiagnostics] = useState<readonly Diagnostic[]>([]);
  const [error, setError] = useState('');
  const [patternOperations, setPatternOperations] = useState<readonly LanguageEditOperation[]>([]);
  const [prepared, setPrepared] = useState<LanguageEdit | null>(null);
  const [support, setSupport] = useState<SelectionDescription | null>(null);
  const [center, setCenter] = useState(['0', '0']);
  const [diameter, setDiameter] = useState(NaN);
  const [shaftDiameter, setShaftDiameter] = useState(NaN);
  const [holeEnd, setHoleEnd] = useState('');
  const deferredPlacement = useRef<{ selection: SelectionDescription; point: readonly number[] } | null>(null);
  const initialFacePlaced = useRef(false);
  const [placementEpoch, setPlacementEpoch] = useState(0);
  const interactiveHole = featureKind !== null && isHoleTool(featureKind);
  const recessedHole = featureKind === 'counterbore' || featureKind === 'countersink';
  const [modes, setModes] = useState<PlacementMode[]>(['absolute', 'absolute']);
  const [checkHole, setCheckHole] = useState(false);
  const [tolerance, setTolerance] = useState('0.001');
  const host = bodies.find(n => n.id === body);
  const roundStock = interactiveHole && host?.kind === 'Cylinder';
  const profileId = interactiveHole ? hostProfile(outline, host)?.id : undefined;
  const [plane, setPlane] = useState<{ id: string; normal: readonly number[] } | null>(null);
  useEffect(() => {
    if (!profileId || !runtime.sketch) return;
    let current = true;
    void runtime.sketch(source, profileId, sourceName, String(pending.revision)).then(sketch => {
      if (current && sketch.frame) setPlane({ id: profileId, normal: sketch.frame.normal });
    }).catch(() => { /* Unresolved profiles retain absolute placement. */ });
    return () => { current = false; };
  }, [runtime, profileId, source, sourceName, pending.revision]);
  const axes = placementAxes(outline, host, support, plane && plane.id === profileId ? plane.normal : undefined);
  const { coordinates, point: centerSource } = resolveCenter(center, modes, axes);
  const coordinate = coordinates.map(Number);
  const through = !!support && /^ThroughAll$/i.test(holeEnd.trim());
  const verify = through && checkHole;
  const missingAxis = modes.some((mode, i) => mode !== 'absolute' && !axes.some(a => a.axis === i));
  const invalidOffset = modes.some((mode, i) => (mode === 'low' || mode === 'high') && !(Number(center[i]) > 0));
  const centerProblem = missingAxis ? 'This face no longer has a matching width. Clear the face and pick it again.'
    : invalidOffset ? 'Enter a positive offset from the selected edge.'
    : support?.support ? holePlacementProblem(support.support, coordinates, diameter) : '';
  const checkProblem = verify && !(Number.isFinite(Number(tolerance)) && Number(tolerance) > 0)
    ? 'Use a positive check tolerance in mm.' : '';
  const sideBlind = support?.selector?.includes('.Side(') && /^Blind\s*\(/i.test(holeEnd);
  const [fittedDepth, setFittedDepth] = useState<number | null>(null);
  const placementError = centerProblem || checkProblem || (sideBlind && recessedHole
    ? 'Recessed holes on this face need Through all. Choose Blind hole for a plain shaft.' : '');
  const generation = useRef(0), preview = useRef<ModelSession | null>(null);
  const show = useRef(props.onPreview); show.current = props.onPreview;
  const release = () => {
    const previous = preview.current; preview.current = null; show.current(null);
    // Host termination may already have released this handle during refresh/unmount.
    if (previous) void previous.dispose().catch(() => undefined);
  };
  const invalidate = () => { generation.current++; release(); setPrepared(null); setDiagnostics([]); setError(''); setState('editing'); };
  const place = (selection: SelectionDescription, point: readonly number[]) => {
    if (!interactiveHole || !selection.support || !selection.selector) return;
    initialFacePlaced.current = true;
    // The compiler outline can arrive after the first viewport click. Retain
    // that intent until its dimensions are available instead of rejecting NaN.
    if (!Number.isFinite(diameter)) {
      deferredPlacement.current = { selection, point: [...point] };
      return;
    }
    deferredPlacement.current = null;
    const requested = localPoint(selection.support, point);
    const position = constrainCenter(selection.support, requested, diameter) ?? requested;
    invalidate(); setSupport(selection);
    const bodyName = /^face\((\w+)\.Side/.exec(selection.selector)?.[1] ?? selection.originFeature;
    const host = bodies.find(n => n.name === bodyName); if (host) setBody(host.id);
    const sameFace = support?.faceId === selection.faceId && support?.selector === selection.selector;
    if (!sameFace) setModes(['absolute', 'absolute']);
    setCenter(position.map((v, i) => {
      const axis = sameFace && axes.find(a => a.axis === i);
      return axis ? placementValue(axis, modes[i], v) : formatNumber(v);
    }));
  };
  if (props.placementRef) props.placementRef.current = {
    place,
    move: point => { if (support) place(support, point); },
    reject: reason => {
      deferredPlacement.current = null;
      initialFacePlaced.current = true;
      invalidate();
      setError(reason);
    },
  };
  useEffect(() => {
    if (!interactiveHole) return;
    const changes = fieldDraft.current?.read();
    const value = (name: string) => changes?.find(c => c.field.toLowerCase() === name)?.value
      ?? draftNode?.fields.find(f => f.name.toLowerCase() === name)?.text ?? '';
    const mm = (name: string) => parseQuantity(value(name))?.number ?? NaN;
    const shaft = mm('diameter');
    const opening = featureKind === 'counterbore' ? mm('counterborediameter') : featureKind === 'countersink' ? mm('countersinkdiameter') : shaft;
    setShaftDiameter(shaft); setDiameter(Math.max(shaft, opening)); setHoleEnd(value('end'));
  }, [placementEpoch, draftNode]);
  useEffect(() => {
    if (Number.isFinite(diameter) && deferredPlacement.current) {
      const intent = deferredPlacement.current;
      place(intent.selection, intent.point);
    }
  }, [diameter]);
  useEffect(() => {
    if (initialFacePlaced.current || !interactiveHole || !props.selection?.support || !Number.isFinite(diameter)) return;
    initialFacePlaced.current = true;
    const frame = props.selection.support;
    const middle = [0, 1].map(i => frame.boundary.reduce((sum, p) => sum + p[i], 0) / frame.boundary.length);
    place(props.selection, worldPoint(frame, middle));
  }, [diameter, draftNode]);
  useEffect(() => {
    props.onPlacementGuide?.(support?.support && !centerProblem ? { selection: support, center: coordinate, diameter, shaftDiameter } : null);
  }, [support, center, modes, diameter, shaftDiameter, centerProblem]);
  useEffect(() => () => { props.onPlacementGuide?.(null); if (props.placementRef) props.placementRef.current = null; }, []);
  useEffect(() => { invalidate(); return () => { generation.current++; release(); }; }, []);
  useEffect(() => {
    if (!draft) return;
    setDraftNode(null);
    let current = true;
    void runtime.outline(draft, 'pending.firmament', String(pending.revision)).then(view => {
      if (!current) return;
      const node = view.nodes[0] ?? null;
      if (rimBody?.kind === 'Extrude' && pending.action.kind === 'feature' && draft === pending.action.item.source) {
        const face = node?.fields.find(field => field.name.toLowerCase() === 'face' && field.text === '+Z');
        if (face) {
          const cap = spliceField(draft, face, 'Top');
          if ('source' in cap) { setDraft(cap.source); return; }
        }
      }
      setDraftNode(node);
    })
      .catch(reason => { if (current) setError(String(reason)); });
    return () => { current = false; };
  }, [draft, runtime, pending.revision]);

  const numeric = (key: keyof typeof numbers) => {
    const value = Number(numbers[key]); if (!numbers[key].trim() || !Number.isFinite(value)) throw new Error('Enter finite numbers in every dimension.');
    if ((key === 'columns' || key === 'rows') && !Number.isInteger(value)) throw new Error('Rows and columns must be whole numbers.'); return value;
  };
  const editedDraft = (overrides: readonly { field: string; value: string }[] = []) => {
    if (!draftNode || !fieldDraft.current) throw new Error('The compiler is preparing the field controls. Try Preview again.');
    const changes = fieldDraft.current.read(); if (!changes) throw new Error('Correct the highlighted field before previewing.');
    let text = draft;
    // Read every live control first; apply value spans from right to left so offsets stay valid.
    for (const field of [...draftNode.fields].sort((a, b) => b.valueSpan.start - a.valueSpan.start)) {
      const change = overrides.find(c => c.field === field.name) ?? changes.find(c => c.field === field.name); if (!change) continue;
      const result = spliceField(text, field, change.value); if ('error' in result) throw new Error(result.error); text = result.source;
    }
    return text;
  };
  const operations = (): readonly LanguageEditOperation[] => {
    switch (pending.action.kind) {
      case 'holePattern':
      case 'finishEdit':
      case 'prism':
      case 'offset': case 'faceOffset': throw new Error('Use the face dimension editor.');
      case 'base': {
        const item = bases.find(i => i.id === base); if (!item) throw new Error('Choose a base shape.');
        if (body) {
          return [{ kind: 'replaceDeclaration', node: body, source: editedDraft() }];
        }
        return [{ kind: 'insertDeclaration', parent: bodyParent(outline, pending.node), source: editedDraft(), name }];
      }
      case 'feature': {
        if (importedFinish) {
          if (!importedBody) throw new Error('Select an edge or face of the imported part.');
          return [{ kind: 'insertFeature', node: importedBody.id, source: editedDraft(), name }];
        }
        if (singleEdge && (!edge?.edgeFinish || !body)) throw new Error('Select a source-owned edge on a body in this document.');
        if (placementError) throw new Error(placementError);
        const overrides = edge?.edgeFinish ? [{ field: 'Face', value: edge.edgeFinish.face }, { field: 'Target', value: edge.edgeFinish.target }]
          : support?.selector ? [{ field: draftNode?.fields.find(f => f.name.toLowerCase() === 'on')?.name ?? 'On', value: support.selector },
          { field: draftNode?.fields.find(f => f.name.toLowerCase() === 'center')?.name ?? 'Center', value: centerSource }] : [];
        const operation = paletteOperation({ ...pending.action.item, source: editedDraft(overrides) }, outline, body || pending.node);
        if ('reason' in operation) throw new Error(operation.reason);
        const feature = { ...operation, name } as LanguageEditOperation;
        if (!verify) return [feature];
        if (!host?.parentId || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
          throw new Error('Give the hole a unique identifier before adding a check.');
        return [feature, { kind: 'insertDeclaration', parent: host.parentId,
          source: `Assert.Near Hole ${name} { center: ${centerSource}; diameter: ${shaftDiameter}mm; tolerance: ${Number(tolerance)}mm }` }];
      }
      case 'patternEditor': { if (!patternOperations.length) throw new Error('Change a layout or recipe, or choose New Pattern.'); return patternOperations; }
      case 'pattern': return [{ kind: 'patternFeature', node: seed, name, grid: { columns: numeric('columns'), rows: numeric('rows'), pitchXmm: numeric('pitchX'), pitchYmm: numeric('pitchY') } }];
      case 'extrude': return [{ kind: 'extrudeProfile', node: profile, value: extrusionEnd, name }];
      case 'pocket': return [{ kind: 'pocketProfile', parent: body, name, value: `${numeric('depth')}mm`,
        ...(pocketShape === 'existing' ? { node: profile } : { declaration: { kind: pocketShape, fields: [
          { name: 'center', value: `[${numeric('x')}mm, ${numeric('y')}mm]` },
          pocketShape === 'Circle2' ? { name: 'diameter', value: `${numeric('diameter')}mm` } : { name: 'size', value: `[${numeric('width')}mm, ${numeric('length')}mm]` },
        ] } }) }];
      case 'placement': {
        if (placementReason) throw new Error(placementReason);
        const values = [...translation, angle]; if (values.some(v => !v.trim() || !Number.isFinite(Number(v)))) throw new Error('Use finite coordinates and angle.');
        return [{ kind: 'setPlacement', node: part, placement: { translationMm: translation.map(Number), axis, angleDegrees: Number(angle) } }];
      }
      case 'mate': {
        if (!assembly || !a || !b) throw new Error('Choose two published component frames.');
        const result = jointOperations(assembly, jointKind, JSON.parse(a), JSON.parse(b), outline, pending.mate?.existing);
        if ('reason' in result) throw new Error(result.reason); return result;
      }
    }
  };
  const applyBlindDepth = (depth: number) => {
    const end = draftNode?.fields.find(f => f.name.toLowerCase() === 'end');
    if (!end) return false;
    const text = editedDraft([{ field: end.name, value: 'Blind(' + depth + 'mm)' }]);
    invalidate();
    setFittedDepth(depth);
    if (text === draft) {
      setDraftReset(n => n + 1);
      setPlacementEpoch(n => n + 1);
    } else setDraft(text);
    return true;
  };
  // Only fit an untouched preset. Preserve any typed depth, including 5 mm.
  const fitBlindPreset = (issues: readonly Diagnostic[], message = '') => {
    if (!sideBlind || featureKind !== 'hole-blind' || placementEpoch !== 0 || fittedDepth !== null) return false;
    const preset = sideDrillLimit(issues, message)?.preset;
    return !!preset && applyBlindDepth(preset);
  };
  const runPreview = async () => {
    invalidate();
    if ((singleEdge || namedTarget) && draftNode && fieldDraft.current) {
      const sizeField = featureKind === 'fillet' ? 'Radius' : 'Distance';
      const text = fieldDraft.current.read()?.find(c => c.field === sizeField)?.value ?? draftNode.fields.find(f => f.name === sizeField)?.text ?? '';
      const problem = edgeSizeProblem(parseQuantity(text)?.number ?? NaN, props.edgeRange?.range, sizeField, namedTarget ? 'This entry' : undefined);
      if (problem) { setError(problem); setState('failed'); return; }
    }
    const ticket = ++generation.current; setState('preparing');
    try {
      const draftOperations = operations();
      const prerequisites = importedFinish && importedBody
        ? await importedFinishPrerequisites(importedBody, importedFinish, sourceName, props.documents, { all: excludeSourceAnnotations, release: [] }) : [];
      if (ticket !== generation.current) return;
      const edit = await runtime.edit(source, [...prerequisites, ...draftOperations], sourceName, String(pending.revision));
      if (ticket !== generation.current) return;
      const documents = { ...props.documents, [sourceName]: edit.text };
      const result = await runtime.preview(props.root === sourceName ? edit.text : documents[props.root], props.root, pending.revision, documents);
      if (ticket !== generation.current) { if (result.model) await result.model.dispose(); return; }
      setDiagnostics(result.diagnostics);
      if (!result.model || result.diagnostics.some(d => d.severity === 'error')) {
        if (result.model) await result.model.dispose();
        if (ticket !== generation.current || fitBlindPreset(result.diagnostics)) return;
        setState('failed'); return;
      }
      preview.current = result.model; show.current(result.model); setPrepared(edit); setState('previewed');
    } catch (reason) { if (ticket === generation.current) {
      const message = reason instanceof Error ? reason.message : String(reason);
      const details = reason && typeof reason === 'object' && 'details' in reason && typeof reason.details === 'string' ? reason.details : '';
      if (fitBlindPreset([], message + '\n' + details)) return;
      setError(details && details !== message ? `${message} ${details}` : message); setState('failed');
    } }
  };
  // Placement is a disposable transaction. Pointer and parameter changes invalidate Apply
  // immediately; only the latest settled candidate may enable it again.
  useEffect(() => {
    if ((!support && !singleEdge && !roundStock) || placementError || !draftNode) return;
    const ticket = generation.current;
    const timer = setTimeout(() => {
      if (generation.current === ticket) void runPreview();
    }, 280);
    return () => clearTimeout(timer);
  }, [support, center, modes, verify, tolerance, diameter, shaftDiameter, placementEpoch, draftNode, singleEdge, roundStock, name, placementError]);
  const choose = (label: string, value: string, items: readonly { value: string; label: string }[], change: (value: string) => void, locked = false) =>
    <label>{label}<select aria-label={label} value={value} disabled={locked || state === 'preparing'} onChange={e => { invalidate(); change(e.target.value); }}>
      {(!value || !items.length) && <option value="">{items.length ? 'Choose…' : 'None available'}</option>}{items.map(i => <option key={i.value} value={i.value}>{i.label}</option>)}
    </select></label>;
  const dimension = (label: string, key: keyof typeof numbers, unit = 'mm') => <label>{label}{unit && ` (${unit})`}<input aria-label={label} type="number" step="any" value={numbers[key]} disabled={state === 'preparing'} onChange={e => { invalidate(); setNumbers(n => ({ ...n, [key]: e.target.value })); }} /></label>;
  const bodyChoice = choose('Body', body, bodies.map(n => ({ value: n.id, label: `${n.name} · ${n.kind}` })), setBody, !!support);
  const profileChoice = choose('Profile', profile, profiles.map(n => ({ value: n.id, label: n.name ?? n.kind })), setProfile);
  const isFeature = pending.action.kind === 'feature';
  const fieldsReady = !isFeature && pending.action.kind !== 'base' || draftNode !== null;
  const automaticPreview = !!support || singleEdge || roundStock;
  const previewIssues = diagnostics.filter(d => d.severity === 'error');
  const failed = !!placementError || !!error || previewIssues.length > 0 || state === 'failed';
  const edgeAdvice = featureKind === 'fillet' || featureKind === 'chamfer'
    ? edgePreviewAdvice(previewIssues, error, featureKind, singleEdge) : null;
  const perforation = featureKind === 'perforation';
  const pickedFaceValue = rimFinish ? pickedRimFace(props.selection, rimBody) : props.selection?.selector;
  const draftSchema = props.schema?.constructs.find(item => item.id === draftNode?.schemaId);
  // The generic EdgeFinish schema lists axis selectors. Extrusion caps also bind by name.
  const fieldSchema = rimBody?.kind === 'Extrude' && draftSchema ? { ...draftSchema, fields: draftSchema.fields.map(field =>
    field.name.toLowerCase() === 'face' ? { ...field, choices: ['Top', 'Bottom'] } : field) } : draftSchema;
  const suggestedDepth = sideBlind && !placementError ? sideDrillLimit(previewIssues, error)?.preset : null;
  const holeAdvice = featureKind && (interactiveHole || perforation) ? holePreviewAdvice(previewIssues, error, featureKind) : null;
  const importedAdvice = importedFinish && (featureKind === 'fillet' || featureKind === 'chamfer')
    ? importedFinishAdvice(previewIssues, error, featureKind, importedFinish.topology) : null;
  const refusal = placementError || importedAdvice || edgeAdvice || holeAdvice || previewRecovery(error, previewIssues, isFeature);
  const inputsLocked = state === 'preparing' && !isFeature;
  useEffect(() => {
    const active = document.activeElement;
    if (failed && active instanceof HTMLElement && fieldsRef.current?.contains(active))
      active.scrollIntoView?.({ block: 'nearest' });
  }, [failed, refusal]);
  const title = namedTarget ? `Round the entry of ${namedTarget.name}` : importedFinish ? (featureKind === 'fillet' ? 'Fillet' : 'Chamfer') + ' selected ' + (importedFinish.topology === 'Edge' ? 'edge' : 'face rim')
    : pending.action.kind === 'feature' ? singleEdge ? `${pending.action.item.id === 'fillet' ? 'Fillet' : 'Chamfer'} selected edge` : `Add ${pending.action.item.label}`
    : pending.action.kind === 'mate' && pending.mate?.existing ? 'Edit mate' : titles[pending.action.kind];

  return <aside className="authoring-panel" aria-label={title}>
    <header><h2 ref={titleRef} tabIndex={-1}>{title}</h2><button onClick={props.onCancel}>Cancel</button></header>
    <div className="authoring-fields" ref={fieldsRef}>
      {['feature', 'pattern', 'pocket'].includes(pending.action.kind) && <label>Name<input aria-label="Feature name" value={name} disabled={inputsLocked} onChange={e => { invalidate(); setName(e.target.value); }} /></label>}
      {pending.action.kind === 'base' && <>{bodyChoice}
        {choose('Base shape', base, bases.map(i => ({ value: i.id, label: i.label })), setBase)}
        <p>Existing features and references remain. Preview checks their compatibility with the replacement.</p>
        {bodies.find(n => n.id === body)?.kind.toLowerCase() !== base && <p>Changing kind replaces the base fields with catalog defaults. Original base fields: {bodies.find(n => n.id === body)?.fields.map(f => `${f.name}: ${f.text}`).join('; ') || 'none'}. Review Source change before Apply.</p>}
        <button onClick={props.onSketch}>New IntelliDraft part…</button></>}
      {isFeature && <>{importedFinish ? <section aria-label="Imported finish selection">
        <strong>{importedFinish.topology === 'Edge' ? 'STEP edge' : 'STEP face rim'} {importedFinish.entity}</strong>
        <p>Set the size, then Preview. Apply saves the finish in Firmament.</p>
        {!geometryOnly(importedBody) && (excludeSourceAnnotations || !!error && /pmi-|PMI|annotations/i.test(error)) && <label className="imported-geometry-consent">
          <input type="checkbox" checked={excludeSourceAnnotations} onChange={event => {
            invalidate();
            setExcludeSourceAnnotations(event.target.checked);
          }} />
          Leave out every annotation of the original STEP
        </label>}
      </section> : singleEdge ? <section aria-label="Selected edge"><strong>{edge?.edgeFinish?.body} · {edge?.edgeFinish?.label}</strong><p>Only this edge is selected. Set the size and inspect the gold preview, then Apply.</p>
        <p className="edge-size-range">{props.edgeRange?.error ? `Size range unavailable: ${props.edgeRange.error}`
          : edgeRangeText(props.edgeRange?.range) ? `Builds with ${featureKind === 'fillet' ? 'Radius' : 'Distance'} ${edgeRangeText(props.edgeRange?.range)}.`
          : 'Finding the sizes this edge takes…'}</p></section> : bodyChoice}
        {interactiveHole && <p className="placement-hint">{roundStock
          ? 'Drill from the top (+Z). Leave X and Y at 0 for a centered bore. Keep the opening inside the rim.'
          : support
          ? modes.includes('center')
            ? 'Centered coordinates stay locked. Choose Absolute position to move them freely.'
            : 'Drag the gold ring or enter the position below. Shift-drag or right-drag moves the camera.'
          : featureKind === 'hole-blind' ? 'Click a flat face to place the blind hole. Blind depth measures the full-diameter shaft.'
          : 'Click a flat face to place the hole, or enter the face and center below.'}</p>}
        {support ? <section aria-label="Face placement">
          <div className="placement-heading"><strong>Selected face · local coordinates</strong>
            <button onClick={() => { invalidate(); setSupport(null); setModes(['absolute', 'absolute']); setCheckHole(false); }}>Clear face</button></div>
          {recessedHole && <p>Gold arrow points into the material. The recess opens on the selected face.</p>}
          {center.map((value, i) => {
            const axis = axes.find(a => a.axis === i), letter = ['X', 'Y'][i];
            const mode = axis ? modes[i] : 'absolute';
            const offset = mode === 'low' || mode === 'high';
            const label = (offset ? 'Offset ' : 'Center ') + letter;
            const change = (next: string) => {
              invalidate();
              setCenter(values => values.map((v, index) => index === i ? next : v));
            };
            return <div className="hole-coordinate" key={i}>
              {axis && <label>{letter} placement<select aria-label={letter + ' placement'} value={mode} onChange={e => {
                const next = e.target.value as PlacementMode;
                setModes(old => old.map((m, j) => i === j ? next : m));
                change(coordinates[i].trim() ? placementValue(axis, next, coordinate[i]) : '');
              }}>
                <option value="absolute">Absolute position</option>
                <option value="center">Centre across {axis.driver}</option>
                <option value="low">Offset from edge · min {letter}</option>
                <option value="high">Offset from edge · max {letter}</option>
              </select></label>}
              <label>{label} (mm)<input aria-label={label} type="number" step="any" disabled={mode === 'center'}
                value={mode === 'center' ? coordinates[i] : value} onChange={e => change(e.target.value)} /></label>
            </div>;
          })}
          {axes.length > 0 && !centerProblem && <code className="hole-expression">{centerSource}</code>}
          {sideBlind && !recessedHole && <small>
            {fittedDepth !== null && placementEpoch === 0 && 'Starting depth adjusted to ' + fittedDepth + ' mm. '}
            Blind depth excludes the 118° drill point.
          </small>}
          {through && <><label className="hole-check"><input type="checkbox" checked={checkHole}
            onChange={e => { invalidate(); setCheckHole(e.target.checked); }} />Check center and diameter on rebuild</label>
            {checkHole && <><label>Check tolerance (mm)<input aria-label="Check tolerance" type="number" step="any"
              value={tolerance} onChange={e => { invalidate(); setTolerance(e.target.value); }} /></label>
              <small>Checks the finished hole against these coordinates and shaft diameter. This does not add a manufacturing tolerance.</small></>}
          </>}
          </section> : null}
        {perforation && <p className="placement-hint">Use +Z for the top of a block. Pitch is the distance between opening centers, and Margin leaves material around the edges.</p>}
        {namedTarget && <><p className="placement-hint">Rounds the entry of the Selection <code>{namedTarget.name}</code>, the hole <code>{namedTarget.reference}</code>. Point the Selection at another hole and the round follows it.</p>
          <p className="edge-size-range">{props.edgeRange?.error ? `Size range unavailable: ${props.edgeRange.error}`
            : edgeRangeText(props.edgeRange?.range) ? `Builds with Radius ${edgeRangeText(props.edgeRange?.range)}.`
            : 'Finding the radii this entry takes…'}</p></>}
        {!namedTarget && rimFinish && !pickedFaceValue && (rimBody?.kind === 'Extrude' || props.selection?.topologyKind === 'Face') && <p className="placement-hint">Choose the Face in this form to finish its rim. On an extrusion, use Top or Bottom. To finish an individual edge, cancel and choose Finish an edge.</p>}
        {!importedFinish && !interactiveHole && !singleEdge && !perforation && (!rimFinish || pickedFaceValue) && <button disabled={!rimFinish && !props.selection?.sourceAddressable || !draftNode || state === 'preparing' || !!preview.current} onClick={() => {
          const field = draftNode?.fields.find(f => ['on', 'face'].includes(f.name.toLowerCase()));
          if (field && pickedFaceValue) {
            try {
              const text = editedDraft([{ field: field.name, value: pickedFaceValue }]);
              invalidate();
              // The picked value may equal the original field even after the editor changed it.
              if (text === draft) setDraftReset(value => value + 1);
              else setDraft(text);
            } catch (reason) { setError((reason as Error).message); }
          }
        }}>Use picked face{pickedFaceValue ? ` · ${pickedFaceValue}` : ''}</button>}
      </>}
      {(isFeature || pending.action.kind === 'base') && (draftNode ? <FieldSet key={`${draftReset}:${draft}`} fields={importedFinish || namedTarget ? draftNode.fields.filter(f => ['radius', 'distance', 'clearance'].includes(f.name.toLowerCase())) : singleEdge ? draftNode.fields.filter(f => !['face', 'target', 'kind'].includes(f.name.toLowerCase())) : roundStock ? draftNode.fields.filter(f => f.name.toLowerCase() !== 'on') : support ? draftNode.fields.filter(f => !['on', 'center'].includes(f.name.toLowerCase())) : draftNode.fields}
        schema={fieldSchema} fieldLabel={interactiveHole || perforation ? holeFieldLabel : undefined}
        disabled={inputsLocked} draftRef={fieldDraft} onDirty={() => { invalidate(); setPlacementEpoch(e => e + 1); }} />
        : <p role="status">Preparing field controls…</p>)}
      {pending.action.kind === 'patternEditor' && <PatternEditor source={source} candidate={prepared?.text ?? null} sourceName={sourceName} revision={pending.revision} node={pending.node} outline={outline} runtime={runtime} disabled={state === 'preparing'} onChange={operations => { invalidate(); setPatternOperations(operations); }} />}
      {pending.action.kind === 'pattern' && <>
        {choose('Seed hole', seed, seeds.map(n => ({ value: n.id, label: n.name ?? n.kind })), setSeed)}
        {dimension('Columns', 'columns', '')}{dimension('Rows', 'rows', '')}{dimension('Column pitch', 'pitchX')}{dimension('Row pitch', 'pitchY')}
        <p>Counts include the original hole. Its identity stays; copies use stable row/column keys. Pitch is measured from the seed center.</p>
      </>}
      {pending.action.kind === 'extrude' && <>{profileChoice}
        <FieldRow field={{ name: 'to', text: extrusionEnd, shape: parseQuantity(extrusionEnd) ? 'quantity' : endField?.shape ?? 'reference', span: endField?.span ?? { start: 0, length: 0 }, valueSpan: endField?.valueSpan ?? { start: 0, length: 0 } }}
          label="Extrusion end" description="Distance along the profile normal, relative to its frame origin." focus={false} disabled={state === 'preparing'} status={null}
          onCommit={value => { invalidate(); setExtrusionEnd(value); return null; }} />
        <p>Start: {startField?.text ?? '0mm'}. Updates a matching extrusion's end and retains its start; creates a new body only when the container is empty. Parameter references stay references until explicitly edited.</p></>}
      {pending.action.kind === 'pocket' && <>{bodyChoice}
        {choose('Pocket outline', pocketShape, [{ value: 'Circle2', label: 'New circle' }, { value: 'Rect2', label: 'New rectangle' }, { value: 'existing', label: 'Existing Profile' }], setPocketShape)}
        {pocketShape === 'existing' ? profileChoice : <>{dimension('Center X', 'x')}{dimension('Center Y', 'y')}
          {pocketShape === 'Circle2' ? dimension('Diameter', 'diameter') : <>{dimension('Width', 'width')}{dimension('Length', 'length')}</>}</>}
        {dimension('Depth', 'depth')}<p>A finite pocket from the top support. A plain Box is converted to an equivalent profile-based stock; other unsupported bases reject in Preview.</p>
      </>}
      {pending.action.kind === 'placement' && <>
        {choose('Component', part, parts.map(p => ({ value: p.id, label: p.name })), setPart)}
        {placementReason ? <><p role="alert">{placementReason}</p>{driver && props.onInspect && <button onClick={() => props.onInspect!(driver.id)}>Select driving mate</button>}</> : <>
          {translation.map((v, i) => <label key={i}>{['X', 'Y', 'Z'][i]} (mm)<input aria-label={`Translation ${['X', 'Y', 'Z'][i]}`} type="number" step="any" value={v} disabled={state === 'preparing'} onChange={e => { invalidate(); setTranslation(t => t.map((n, j) => i === j ? e.target.value : n)); }} /></label>)}
          {choose('Rotation axis', axis, ['X', 'Y', 'Z'].map(v => ({ value: v, label: v })), v => setAxis(v as 'X' | 'Y' | 'Z'))}
          <label>Angle (deg)<input aria-label="Rotation angle" type="number" step="any" value={angle} disabled={state === 'preparing'} onChange={e => { invalidate(); setAngle(e.target.value); }} /></label>
          <p>Relative to the parent origin. Mate-driven components must be changed through their mate.</p></>}
      </>}
      {pending.action.kind === 'mate' && <>
        {choose('Fixed frame', a, ends.map(e => ({ value: JSON.stringify({ part: e.part, port: e.port }), label: e.label })), setA)}
        {choose('Moving frame', b, ends.map(e => ({ value: JSON.stringify({ part: e.part, port: e.port }), label: e.label })), setB)}
        {pending.mate?.existing ? <p>Mate type: {jointKind} · authored contract and options retained</p> : choose('Mate type', jointKind, props.jointKinds.map(k => ({ value: k, label: k })), setJointKind)}
        <p>The moving component's absolute Placement is replaced by this relationship. Its other source and published frames remain.</p>
      </>}
      {prepared && <details><summary>Source change</summary><pre>{prepared.text}</pre></details>}
    </div>
    <footer className="authoring-footer">
      {failed ? <div role="alert">
        <strong>Preview refused · source unchanged</strong>
        <p>{refusal}</p>
        {suggestedDepth && <button onClick={() => applyBlindDepth(suggestedDepth)}>Use {suggestedDepth} mm depth</button>}
        {(error || previewIssues.length > 0) && <details><summary>Technical details</summary>
          {error && <p>{error}</p>}
          {previewIssues.map((d, i) => <p key={i}><b>{d.code}</b> · {d.message}{d.source && <small>{d.source.source}:{d.source.line}:{d.source.column} (preview source)</small>}</p>)}
        </details>}
      </div> : fieldsReady && <p role="status">{state === 'preparing' ? 'Checking preview…'
        : state === 'previewed' ? 'Preview ready. Apply to update the part.'
        : automaticPreview ? 'Preview updates as you edit. Apply when it’s ready.'
        : 'Click Preview to check this feature and enable Apply.'}</p>}
      <div className="authoring-actions">
        <button disabled={!fieldsReady || state === 'preparing' || !!placementError || !!placementReason && pending.action.kind === 'placement'} onClick={() => void runPreview()}>Preview</button>
        <button className="primary" disabled={!prepared || state !== 'previewed' || !!placementError} title={failed ? 'Resolve the preview issue to enable Apply' : 'Apply the accepted preview'} onClick={() => prepared && props.onApply(prepared, title)}>Apply</button>
      </div>
    </footer>
  </aside>;
}

function previewRecovery(error: string, issues: readonly Diagnostic[], feature: boolean): string {
  const first = issues[0];
  const summary = (error || first?.message || '').split('\n', 1)[0]
    .trim().replace(/^[A-Za-z][\w-]*:[\w.:-]+(?:\s+|$)/, '');
  // Keep a readable compiler or field explanation. Codes and stack traces belong in details.
  if (summary.includes(' ') && !/^[\w.-]+Exception\b/.test(summary)) return summary;
  return feature
    ? 'This feature did not build here. Check its size and the selected face or edge, then try Preview again.'
    : 'Check the selected items and their values, then try Preview again.';
}
