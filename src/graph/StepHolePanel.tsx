import { useEffect, useState } from 'react';
import type { LanguageEdit, LanguageEditOperation, ModelSession, OutlineNode, SelectionDescription, StepAsset, StepHole } from '@aetheris/cad';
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
  nodes: readonly OutlineNode[]): LanguageEditOperation[] {
  const insert = (source: string): LanguageEditOperation => ({ kind: 'insertDeclaration', parent: target.node.parentId, source });
  const { node, hole, remove, asset } = target;
  const body = node.name;
  const margin = Math.max(.1, 2 * (asset.importTolerance ?? .001));
  const fields = `on: ${body}.Face("${face}")
    center: ${point(center)}
    diameter: ${numeric(diameter)}mm
    end: ThroughAll`;
  if (!hole) return [insert(`Modify ${body} {
  Hole<Shaft> ${name} {
    ${fields}
    clearance: ${numeric(margin)}mm
  }
}`)];
  const { axis, depth } = hole;
  function bounds(at: readonly number[], size: number) {
    const corner = (sign: number) => point(at.map((v,i) => i === axis
      ? v - (sign < 0 ? depth : 0) : v + sign * (size / 2 + margin)));
    return `{ min: ${corner(-1)}; max: ${corner(1)} }`;
  }
  const before = bounds(hole.center, hole.diameter);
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
    const changes = [set('center', point(center)), set('diameter', numeric(diameter) + 'mm')];
    if (sourceBox) changes.push(set('within', '[' + sourceBox + ', ' + bounds(center, diameter) + ']'));
    return changes;
  }
  return [insert(`Recognize ${body} {
  Region ${name} {
    kind: HoleShaft
    candidate: "${hole.id}"
  }
}`), insert(remove ? `Remove ${body}.${name} {
  within: ${before}
}` : `Replace ${body}.${name} with Hole<Shaft> ${name} {
  ${fields}
  within: [${before}, ${bounds(center, diameter)}]
}`)];
}

export function StepHolePanel(props: AuthoringProps & { target: StepHoleTarget }) {
  const { target, placementRef, onPlacementGuide, onPreview, runtime, source, sourceName, root, documents, pending } = props;
  const { hole, node } = target;
  const [remove, setRemove] = useState(target.remove);
  const title = remove ? 'Remove through hole' : hole ? 'Edit through hole' : 'Add through hole';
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
  const issue = pickError || (!face || axis < 0 ? 'Click a flat STEP face perpendicular to X, Y or Z.'
    : !center.every(Number.isFinite) ? 'Click the face to choose the center.'
    : !(diameter > 0 && Number.isFinite(diameter)) ? 'Enter a positive diameter.'
    : hole && !remove && size === numeric(hole.diameter) && coordinates.every((c,i) => c === numeric(hole.center[i])) ? 'Change the center or diameter to preview.' : '');
  const name = hole?.feature ?? 'Bore' + index;
  const key = issue ? '' : JSON.stringify([face, center, diameter, remove]);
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
      onPlacementGuide?.({ selection: entry, center: localPoint(entry.support, coordinates.map(Number)), diameter, lockPlane: !!hole });
    }
    return () => onPlacementGuide?.(null);
  }, [onPlacementGuide, entry, coordinates, diameter, hole, remove]);

  useEffect(() => {
    setPreview(null);
    if (!key) return;
    let current = true;
    let model: ModelSession | null = null;
    async function build() {
      try {
        const pin = await importedFinishPrerequisites(node, { assetPath: target.asset.path }, sourceName, documents);
        const [face, center, diameter, remove]: [string, number[], number, boolean] = JSON.parse(key);
        const changes = operations({ ...target, remove }, name, face, center, diameter, props.outline.nodes);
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
      <p className="placement-hint">{remove ? 'Fill this opening on both faces. The original STEP stays unchanged.'
        : hole ? 'Drag the gold ring or enter model coordinates. The entry and exit planes stay fixed.'
        : 'Click a flat face to drill through. Drag to move the center or enter model coordinates.'}</p>
      {hole && <p>Original Ø{numeric(hole.diameter)} mm · {numeric(hole.depth)} mm through · {face}</p>}
      {hole?.openingWall != null && <p>Minimum wall at openings · {wallText(hole.openingWall)} mm</p>}
      {!remove && <>
        {axis >= 0 && coordinates.map((v,i) => i !== axis && <label key={i}>Center {'XYZ'[i]} (mm)
          <input value={v} onChange={e => { setPickError(''); setCoordinates(coordinates.map((c,j) => j === i ? e.target.value : c)); }} /></label>)}
        <label>Diameter (mm)<input value={size} onChange={e => { setPickError(''); setSize(e.target.value); }} /></label>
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
