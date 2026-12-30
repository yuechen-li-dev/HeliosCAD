import { useEffect, useState } from 'react';
import type { LanguageEdit, LanguageEditOperation, ModelSession, OutlineNode, SelectionDescription, StepAsset, StepBoreProfile, StepHole } from '@aetheris/cad';
import { localPoint } from '../viewport/featurePlacement';
import type { AuthoringProps } from './AuthoringPanel';
import { importedFinishPrerequisites } from './importedEdgeFinish';

export interface StepHoleTarget {
  asset: StepAsset; node: OutlineNode; hole?: StepHole; remove: boolean; entry: SelectionDescription | null;
}

const wallText = (mm: number) => mm > 0 && mm < .001 ? '<0.001' : String(Number(mm.toFixed(3)));
const numeric = (value: number) => String(Number(value.toFixed(9)));
const point = (xyz: readonly number[]) => `Point3(${xyz.map(v => numeric(v) + 'mm').join(', ')})`;

// Bounds describe two local patches, never a swept slot between the old and new axes.
function operations(target: StepHoleTarget, name: string, face: string, center: number[], diameter: number,
  nodes: readonly OutlineNode[], profile: StepBoreProfile): LanguageEditOperation[] {
  const insert = (source: string): LanguageEditOperation => ({ kind: 'insertDeclaration', parent: target.node.parentId, source });
  const { node, hole, remove, asset } = target;
  const body = node.name;
  const margin = Math.max(.1, 2 * (asset.importTolerance ?? .001));
  const { family, blindDepth, mouthDiameter, counterboreDepth, includedAngle } = profile;
  const fields: Record<string, string> = {
    on: `${body}.Face("${face}")`, center: point(center), diameter: numeric(diameter) + 'mm',
    end: blindDepth == null ? 'ThroughAll' : `Blind(${numeric(blindDepth)}mm)`,
  };
  if (blindDepth != null) fields.termination = 'Flat';
  if (mouthDiameter != null) fields[family === 'Counterbore' ? 'counterboreDiameter' : 'countersinkDiameter'] = numeric(mouthDiameter) + 'mm';
  if (counterboreDepth != null) fields.counterboreDepth = numeric(counterboreDepth) + 'mm';
  if (includedAngle != null) fields.countersinkAngle = numeric(includedAngle) + 'deg';
  const bodyText = Object.entries(fields).map(([k,v]) => k + ': ' + v).join('\n    ');
  const drill = insert(`Modify ${body} {
  Hole<${family}> ${name} {
    ${bodyText}
    clearance: ${numeric(margin)}mm
  }
}`);
  if (!hole) return [drill];
  const { axis, depth, sign = 1 } = hole;
  function bounds(at: readonly number[], size: number, axial?: string[]) {
    const corner = (side: number) => {
      const coords = at.map((v, i) => i === axis
        ? axial?.[side < 0 ? 0 : 1] ?? numeric(v - (side === -sign ? sign * depth : 0)) + 'mm'
        : numeric(v + side * (size / 2 + margin)) + 'mm');
      return 'Point3(' + coords.join(', ') + ')';
    };
    return `{ min: ${corner(-1)}; max: ${corner(1)} }`;
  }
  const before = bounds(hole.center, hole.profile?.mouthDiameter ?? hole.diameter);
  if (hole.feature) {
    // Reuse the original statement. Never replay an edit as a second cut.
    const matches = nodes.filter(n => n.kind === 'Hole' && n.name === name ||
      n.kind === 'Replace' && n.name === body + '.' + name);
    const feature = matches[0];
    const parent = nodes.find(n => n.id === feature?.parentId);
    if (!feature || matches.length !== 1 || !parent) throw new Error('Select the unique hole declaration in Source to revise it.');
    const original = feature.fields.find(f => f.name.toLowerCase() === 'within')?.text;
    // Keep the original suppression envelope, even after moving the center again.
    const sourceBox = original && /^\[\s*(\{[^{}]+\})\s*,/.exec(original)?.[1];
    if (feature.kind === 'Replace' && !sourceBox) throw new Error('Edit the custom bounds for this replacement in Source.');
    if (remove) {
      if (sourceBox) {
        const previous = parent.children[parent.children.indexOf(feature.id) - 1];
        return [{ kind: 'removeDeclaration', node: feature.id },
          { kind: 'insertDeclaration', parent: parent.id, after: previous, source: 'Remove ' + feature.name + ' { within: ' + sourceBox + ' }' }];
      }
      return [{ kind: 'removeDeclaration', node: parent.kind === 'Modify' && parent.children.length === 1 ? parent.id : feature.id }];
    }
    const set = (field: string, value: string): LanguageEditOperation => ({ kind: 'setField', node: feature.id, field, value });
    // An earlier drill executes on the original plane, even if an OffsetFace
    // subsequently moved it. Only edit in-plane coordinates on that statement.
    const oldPoint = feature.fields.find(f => f.name.toLowerCase() === 'center')?.text;
    const coords = oldPoint && /^Point3\(([^()]*)\)$/i.exec(oldPoint)?.[1].split(',');
    if (center.every((v, i) => i === axis || numeric(v) === numeric(hole.center[i]))) {
      delete fields.center;
    } else if (coords && coords.length === 3) {
      fields.center = `Point3(${center.map((v, i) => i === axis ? coords[i].trim() : numeric(v) + 'mm').join(', ')})`;
    }
    const changes: LanguageEditOperation[] = Object.entries(fields).filter(([key]) => key !== 'on').map(([k,v]) => set(k,v));
    if (!blindDepth && feature.fields.some(f => f.name.toLowerCase() === 'termination'))
      changes.push({ kind: 'removeField', node: feature.id, field: 'termination' });
    if (sourceBox) {
      // A replacement must also retain the pre-resize axial limits of its two patches.
      const axial = [...sourceBox.matchAll(/Point3\(([^()]*)\)/gi)].map(m => m[1].split(',')[axis]?.trim());
      if (axial.length !== 2 || !axial.every(Boolean)) throw new Error('Edit the custom bounds for this replacement in Source.');
      const destination = bounds(center, diameter, axial);
      changes.push(set('within', '[' + sourceBox + ', ' + destination + ']'));
    }
    return changes;
  }
  if (hole.profile) {
    // Seal the complete original cavity before cutting the new profile. Both
    // declarations are compiled and committed as a single source transaction.
    const region = name + 'Original';
    const restore = [insert(`Recognize ${body} {
  Region ${region} {
    kind: Bore
    stepFaceEntities: [${hole.walls.map(id => '"#' + id + '"').join(', ')}]
  }
}`), insert(`Remove ${body}.${region} {
  within: ${before}
}`)];
    return remove ? restore : [...restore, drill];
  }
  return [insert(`Recognize ${body} {
  Region ${name} {
    kind: HoleShaft
    candidate: "${hole.id}"
  }
}`), insert(remove ? `Remove ${body}.${name} {
  within: ${before}
}` : `Replace ${body}.${name} with Hole<Shaft> ${name} {
  ${bodyText}
  within: [${before}, ${bounds(center, diameter)}]
}`)];
}

export function StepHolePanel(props: AuthoringProps & { target: StepHoleTarget }) {
  const { target, placementRef, onPlacementGuide, onPreview, runtime, source, sourceName, root, documents, pending } = props;
  const { hole, node } = target;
  const [remove, setRemove] = useState(target.remove);
  const tool = pending.action.item?.id;
  const initial = hole?.profile;
  const [family, setFamily] = useState<StepBoreProfile['family']>(initial?.family ??
    (tool === 'counterbore' ? 'Counterbore' : tool === 'countersink' ? 'Countersink' : 'Shaft'));
  const [blind, setBlind] = useState(initial?.blindDepth != null || tool === 'hole-blind');
  const [depth, setDepth] = useState(numeric(initial?.blindDepth ?? 5));
  const [mouth, setMouth] = useState(numeric(initial?.mouthDiameter ?? 10));
  const [seat, setSeat] = useState(numeric(initial?.counterboreDepth ?? 3));
  const [angle, setAngle] = useState(numeric(initial?.includedAngle ?? 90));
  const recessed = family !== 'Shaft';
  const title = (remove ? 'Remove ' : hole ? 'Edit ' : 'Add ') +
    (recessed ? family.toLowerCase() : blind ? 'blind hole' : 'through hole');
  const profile: StepBoreProfile = { family, blindDepth: blind ? Number(depth) : undefined,
    mouthDiameter: recessed ? Number(mouth) : undefined, counterboreDepth: family === 'Counterbore' ? Number(seat) : undefined,
    includedAngle: family === 'Countersink' ? Number(angle) : undefined };
  const unchanged = depth === numeric(initial?.blindDepth ?? 5) && blind === (initial?.blindDepth != null)
    && mouth === numeric(initial?.mouthDiameter ?? 10) && seat === numeric(initial?.counterboreDepth ?? 3)
    && angle === numeric(initial?.includedAngle ?? 90);
  const [entry, setEntry] = useState(target.entry);
  const [coordinates, setCoordinates] = useState(() => hole?.center.map(numeric) ?? ['', '', '']);
  const [size, setSize] = useState(numeric(hole?.diameter ?? 6));
  const [pickError, setPickError] = useState('');
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<{ key: string; edit?: LanguageEdit; error?: string; wall?: number | null; warnings?: string[] } | null>(null);
  const axis = hole?.axis ?? entry?.support?.normal.findIndex(v => Math.abs(v) > 1 - 1e-10) ?? -1;
  const face = hole ? '#' + hole.entry : entry?.selector?.match(/\.face\("(#\d+)"\)$/i)?.[1];
  const center = coordinates.map(c => c.trim() ? Number(c) : NaN);
  const diameter = Number(size);
  let index = 1;
  while (source.includes('Bore' + index)) index++;
  const issue = remove ? '' : pickError || (!face || axis < 0 ? 'Click a flat STEP face perpendicular to X, Y or Z.'
    : !center.every(Number.isFinite) ? 'Click the face to choose the center.'
    : !(diameter > 0 && Number.isFinite(diameter)) ? 'Enter a positive diameter.'
    : blind && !(Number(depth) > 0 && Number.isFinite(Number(depth))) ? 'Enter the full depth from the entry face.'
    : recessed && !(Number(mouth) > diameter && Number.isFinite(Number(mouth))) ? 'The recess must be wider than the shaft.'
    : family === 'Counterbore' && !(Number(seat) > 0 && Number.isFinite(Number(seat))) ? 'Enter a positive recess depth.'
    : family === 'Countersink' && !(Number(angle) > 0 && Number(angle) < 180) ? 'Enter an included angle between 0° and 180°.'
    : hole && unchanged && size === numeric(hole.diameter) && coordinates.every((c,i) => c === numeric(hole.center[i])) ? 'Change a dimension or move the center to preview.' : '');
  const name = hole?.feature ?? 'Bore' + index;
  const key = issue ? '' : JSON.stringify([face, center, diameter, remove, profile]);
  const accepted = preview?.key === key ? preview : null;
  useEffect(() => {
    if (!placementRef || remove) return;
    const place = (selection: SelectionDescription, p: readonly number[]) => {
      if (!hole) setEntry(selection);
      setPickError('');
      setCoordinates(p.map((v,i) => i === hole?.axis ? numeric(hole.center[i]) : numeric(v)));
    };
    placementRef.current = { place, move: p => { if (entry) place(entry, p); }, reject: setPickError };
    return () => { placementRef.current = null; };
  }, [placementRef, entry, hole, remove]);

  useEffect(() => {
    if (!remove && entry?.support && coordinates.every(c => c.trim() && Number.isFinite(Number(c)))) {
      onPlacementGuide?.({ selection: entry, center: localPoint(entry.support, coordinates.map(Number)), diameter: recessed ? Number(mouth) : diameter, shaftDiameter: recessed ? diameter : undefined, lockPlane: !!hole });
    }
    return () => onPlacementGuide?.(null);
  }, [onPlacementGuide, entry, coordinates, diameter, hole, remove, mouth, recessed]);

  useEffect(() => {
    setPreview(null);
    if (!key) return;
    let current = true;
    let model: ModelSession | null = null;
    async function build() {
      try {
        const pin = await importedFinishPrerequisites(node, { assetPath: target.asset.path }, sourceName, documents);
        const [face, center, diameter, remove, profile]: [string, number[], number, boolean, StepBoreProfile] = JSON.parse(key);
        const changes = operations({ ...target, remove }, name, face, center, diameter, props.outline.nodes, profile);
        const edit = await runtime.edit(source, [...pin.filter(op => op.kind === 'setField' && op.field === 'textSha256'),
          ...changes], sourceName, String(pending.revision));
        if (!current) return;
        const project = { ...documents, [sourceName]: edit.text };
        const result = await runtime.preview(project[root], root, pending.revision, project);
        const error = result.diagnostics.find(d => d.severity === 'error');
        if (!current || error || !result.model) {
          await result.model?.dispose();
          if (current) setPreview({ key, error: error?.message ?? 'The edited solid did not build.' });
          return;
        }
        model = result.model;
        onPreview(model);
        const wall = model.mesh.importedAsset?.holes?.find(h => h.feature === name)?.openingWall;
        const warnings = result.diagnostics.filter(d => d.severity === 'warning' && /pmi|annotation|dimension|tolerance/i.test(d.message)).map(d => d.message);
        setPreview({ key, edit, wall, warnings: [...new Set(warnings)] });
      } catch (e) { if (current) setPreview({ key, error: e instanceof Error ? e.message : String(e) }); }
    }
    const timer = setTimeout(() => void build(), 240);
    return () => { current = false; clearTimeout(timer); if (model) { onPreview(null); void model.dispose(); } };
  }, [key, retry, props.outline.nodes, name, target, documents, node, target.asset.path, root, runtime, source, sourceName, pending.revision, onPreview]);

  return <aside className="authoring-panel" aria-label={title}>
    <header><h2>{title}</h2><button onClick={props.onCancel}>Cancel</button></header>
    <div className="authoring-fields">
      <p className="placement-hint">{remove ? 'Fill the whole opening, including any seat or floor. The original STEP stays unchanged.'
        : hole ? 'Drag the gold ring or enter model coordinates. Depth is measured from the entry face.'
        : 'Click a flat face to place the opening. Drag the ring to move it. Depth starts at that face.'}</p>
      {hole && <p>Original Ø{numeric(hole.diameter)} mm · {numeric(hole.depth)} mm {initial?.blindDepth ? 'deep' : 'through'} · {face}</p>}
      {hole?.openingWall != null && <p>Minimum wall at openings · {wallText(hole.openingWall)} mm</p>}
      {!remove && <>
        {!hole && <label>Hole type<select value={family} onChange={e => setFamily(e.target.value as StepBoreProfile['family'])}>
          <option value="Shaft">Plain</option><option>Counterbore</option><option>Countersink</option>
        </select></label>}
        {axis >= 0 && coordinates.map((v,i) => i !== axis && <label key={i}>Center {'XYZ'[i]} (mm)
          <input value={v} onChange={e => { setPickError(''); setCoordinates(coordinates.map((c,j) => j === i ? e.target.value : c)); }} /></label>)}
        <label>Diameter (mm)<input value={size} onChange={e => { setPickError(''); setSize(e.target.value); }} /></label>
        {recessed && <label>{family} diameter (mm)<input value={mouth} onChange={e => setMouth(e.target.value)} /></label>}
        {family === 'Counterbore' && <label>Counterbore depth (mm)<input value={seat} onChange={e => setSeat(e.target.value)} /></label>}
        {family === 'Countersink' && <label>Included angle (°)<input value={angle} onChange={e => setAngle(e.target.value)} /></label>}
        {(!hole || initial) && <label>End<select value={blind ? 'blind' : 'through'} onChange={e => setBlind(e.target.value === 'blind')}>
          <option value="through">Through all</option><option value="blind">Blind · flat floor</option>
        </select></label>}
        {blind && <label>Blind depth (mm)<input value={depth} onChange={e => setDepth(e.target.value)} /></label>}
      </>}
      {hole && <button onClick={() => { setPickError(''); setRemove(!remove); }}>{remove ? 'Back to edit' : 'Remove hole…'}</button>}
    </div>
    <footer className="authoring-footer">
      {accepted?.edit && !remove && <p>Minimum wall at openings after edit · {accepted.wall != null ? wallText(accepted.wall) + ' mm' : 'unavailable'}</p>}
      {accepted?.warnings?.map(message => <p key={message}>{message}</p>)}
      <p role={accepted?.error ? 'alert' : 'status'}>{issue || accepted?.error || (accepted?.edit ? 'Preview ready · Source unchanged' : 'Checking the complete solid…')}</p>
      <div className="authoring-actions">
        <button disabled={!key} onClick={() => { setPreview(null); setRetry(n => n+1); }}>Preview</button>
        <button className="primary" disabled={!accepted?.edit} onClick={() => accepted?.edit && props.onApply(accepted.edit, title)}>Apply</button>
      </div>
    </footer>
  </aside>;
}
