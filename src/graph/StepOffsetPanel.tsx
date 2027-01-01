import { useCallback, useEffect, useState } from 'react';
import type { LanguageEdit, ModelSession, OutlineNode, StepOffsetGuide } from '@aetheris/cad';
import type { AuthoringProps } from './AuthoringPanel';
import { importedFinishPrerequisites, type SourceExclusion } from './importedEdgeFinish';
import { plainRefusal, SourceRequirements, useSourceRequirements } from './SourceRequirements';
import { type OffsetControl, rounded, snapSize } from '../viewport/offsetControl';
import './stepOffset.css';

export interface OffsetTarget {
  node: OutlineNode; assetPath: string; entity: number; guide: StepOffsetGuide; rim: OffsetControl['rim'];
}

const mm = (n: number) => rounded(n) + ' mm';
const signed = (n: number) => (n > 0 ? '+' : '') + mm(n);

export function StepOffsetPanel(props: AuthoringProps & { target: OffsetTarget }) {
  const { target, onOffset } = props;
  const { guide: g, rim } = target;
  const [relative, setRelative] = useState(false);
  const [input, setInput] = useState(String(rounded(g.size)));
  const [step, setStep] = useState(1);
  const [reserve, setReserve] = useState(String(rounded(Math.max(g.clearance, Math.min(1, g.size - g.minimumSize + g.clearance)))));
  const axis = 'XYZ'[g.axis], direction = (g.sign > 0 ? '+' : '−') + axis;
  const dimension = ['Width', 'Depth', 'Height'][g.axis];
  const size = input.trim() ? Number(input) + (relative ? g.size : 0) : NaN;
  const distance = size - g.size;
  const gap = size - g.minimumSize + g.clearance;
  const minimum = Math.ceil((g.minimumSize + Math.max(0, (Number(reserve) || 0) - g.clearance)) * 1e6 - 1e-7) / 1e6;
  const change = useCallback((value: number) => setInput(String(rounded(value - (relative ? g.size : 0)))), [relative, g.size]);
  const issue = !Number.isFinite(size) ? 'Enter a size in millimetres.'
    : !Number.isFinite(Number(reserve)) || Number(reserve) < g.clearance ? 'Keep at least ' + mm(g.clearance) + ' of clearance.'
    : size < minimum - 1e-9 ? 'Use ' + mm(minimum) + ' or more to clear ' + g.limit + '. Move the feature first if you need more travel.'
    : '';
  const valid = !issue && Math.abs(distance) > 1e-6;
  const key = valid ? (relative ? 'offset: ' : 'size: ') + rounded(Number(input)) + 'mm\n    clearance: ' + rounded(Number(reserve)) + 'mm' : '';
  const requirements = useSourceRequirements(target.node);
  const result = useStepResize(props, target, 'OffsetFace', key || null, requirements.exclusion);
  const current = Number.isFinite(size) ? size : g.size;
  const error = plainRefusal(result?.error);
  useEffect(() => {
    const control: OffsetControl = { guide: g, rim, size: current, step, minimum, change, invalid: !!issue };
    onOffset?.(control);
    return () => onOffset?.(null);
  }, [onOffset, g, rim, current, step, minimum, change, issue]);

  return <aside className="authoring-panel offset-panel" aria-label="Move face">
    <header><h2>Move face · {direction}</h2><button onClick={props.onCancel}>Cancel</button></header>
    <div className="authoring-fields">
      <p className="placement-hint">Drag the gold arrow to grow or shrink. Hold Shift for finer steps. The opposite face stays fixed.</p>
      <div className="offset-readout"><span>{dimension} · {axis}</span>
        <strong>{rounded(g.size)} → {Number.isFinite(size) ? mm(size) : '—'}</strong>
        <span>{Number.isFinite(size) ? signed(distance) : '—'} along {direction}</span>
      </div>
      <div className="offset-modes">{['Finished size', 'Offset'].map((label, i) =>
        <button key={label} aria-pressed={relative === !!i} onClick={() => {
          setRelative(!!i); setInput(String(rounded(current - (i ? g.size : 0))));
        }}>{label}</button>)}</div>
      <label>{relative ? 'Offset (mm)' : 'Finished size (mm)'}
        <input autoFocus inputMode="decimal" value={input} onFocus={e => e.target.select()} onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault(); change(snapSize(current + (e.key === 'ArrowUp' ? 1 : -1) * step, step, minimum));
          }} /></label>
      <label>Drag step<select value={step} onChange={e => setStep(Number(e.target.value))}>
        {[5, 1, .5, .1, .01].map(v => <option key={v} value={v}>{mm(v)}</option>)}
      </select></label>
      <label>Keep clear (mm)<input inputMode="decimal" value={reserve} onChange={e => setReserve(e.target.value)} /></label>
      <div className="offset-effects">
        <strong>Travel limit</strong>
        <span>Minimum {dimension.toLowerCase()} {mm(minimum)} · limited by {g.limit}</span>
        {Number.isFinite(gap) && <span>{gap >= 0 ? mm(gap) + ' clear' : mm(-gap) + ' past the limit'}</span>}
        <strong>{g.through + g.blind ? 'Features on this face' : 'Other features stay fixed'}</strong>
        {g.through > 0 && <span>Through holes ({g.through}) stay through.</span>}
        {g.recesses > 0 && <span>Recesses ({g.recesses}) keep their diameter and depth.</span>}
        {g.blind > 0 && <span>Blind holes ({g.blind}) keep their depth from this face.</span>}
        {g.through + g.blind > 0 && <span>Hole centers stay fixed across the face.</span>}
      </div>
      <SourceRequirements state={requirements} error={result?.error} />
    </div>
    <footer className="authoring-footer">
      {result?.warnings?.map((warning, i) => <p key={i}>{warning}</p>)}
      <p role={issue || error ? 'alert' : 'status'}>{issue || error ||
        (!key ? 'Choose a different size to preview.' : result?.edit ? 'Preview ready · STEP rechecked' : 'Checking the revised solid…')}</p>
      <div className="authoring-actions"><button onClick={() => change(g.size)}>Reset</button>
        <button className="primary" disabled={!result?.edit} onClick={() => result?.edit && props.onApply(result.edit, 'Move face ' + direction)}>Apply</button>
      </div>
    </footer>
  </aside>;
}

export interface FaceTarget { node: OutlineNode; assetPath: string; entity: number }

/** A flat face that is not an end of the part: a step, a pocket wall, a sloped side. Only its distance is asked for. */
export function StepFaceOffsetPanel(props: AuthoringProps & { target: FaceTarget }) {
  const { target } = props;
  const [input, setInput] = useState('');
  const [reserve, setReserve] = useState('0.1');
  const distance = Number(input), clear = Number(reserve);
  const issue = !input.trim() ? '' : !Number.isFinite(distance) ? 'Enter a distance in millimetres.' : !(clear > 0) ? 'Keep a clearance above zero.' : '';
  const key = !input.trim() || issue || !distance ? null : 'offset: ' + rounded(distance) + 'mm\n    clearance: ' + rounded(clear) + 'mm';
  const requirements = useSourceRequirements(target.node);
  const result = useStepResize(props, target, 'OffsetFace', key, requirements.exclusion);
  const error = issue || plainRefusal(result?.error);
  return <aside className="authoring-panel offset-panel" aria-label="Move face">
    <header><h2>Move face · STEP #{target.entity}</h2><button onClick={props.onCancel}>Cancel</button></header>
    <div className="authoring-fields">
      <p className="placement-hint">The face moves along its own normal. Its neighbors extend or trim to meet it, and rounds on it go along.</p>
      <label>Offset (mm)<input autoFocus inputMode="decimal" value={input} placeholder="Positive adds material" onChange={e => setInput(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault(); setInput(String(rounded((Number(input) || 0) + (e.key === 'ArrowUp' ? .5 : -.5))));
        }} /></label>
      <label>Keep clear (mm)<input inputMode="decimal" value={reserve} onChange={e => setReserve(e.target.value)} /></label>
      <div className="offset-effects">
        <strong>What stays</strong>
        <span>Drilled recesses and flat blind holes keep their depth from this face.</span>
        <span>Pockets keep their floor in place.</span>
      </div>
      <SourceRequirements state={requirements} error={result?.error} />
    </div>
    <footer className="authoring-footer">
      {result?.warnings?.map((warning, i) => <p key={i}>{warning}</p>)}
      <p role={error ? 'alert' : 'status'}>{error || (!key ? 'Enter a distance to preview.' : result?.edit ? 'Preview ready · STEP rechecked' : 'Checking the revised solid…')}</p>
      <div className="authoring-actions">
        <button className="primary" disabled={!result?.edit} onClick={() => result?.edit && props.onApply(result.edit, 'Move face #' + target.entity)}>Apply</button>
      </div>
    </footer>
  </aside>;
}

export function useStepResize(props: AuthoringProps, target: Pick<OffsetTarget, 'node' | 'assetPath' | 'entity'>,
  operation: 'EditHolePattern' | 'OffsetFace' | 'ResizePocket' | 'ResizeBoss' | 'RemovePocket' | 'RemoveBoss' | 'RemoveFinish' | 'ReplaceFinish<Fillet>' | 'ReplaceFinish<Chamfer>' | 'EdgeFinish<Fillet>' | 'EdgeFinish<Chamfer>',
  key: string | null, exclude: SourceExclusion, selector: 'Edge' | 'Face' = 'Face') {
  const { pending, documents, sourceName, source, root, runtime, onPreview } = props;
  const { node, assetPath, entity } = target;
  const token = JSON.stringify([operation, selector, entity, key, exclude, pending.revision]);
  const [preview, setPreview] = useState<{ key: string; edit?: LanguageEdit; error?: string; warnings?: string[] }>();
  useEffect(() => {
    if (key === null) return;
    let alive = true;
    let model: ModelSession | null = null;
    const timer = setTimeout(async () => {
      try {
        const pin = await importedFinishPrerequisites(node, { assetPath }, sourceName, documents, exclude);
        let n = 1;
        const prefix = operation.startsWith('Remove') ? 'Suppress' : operation.startsWith('Replace') ? 'Refinish' : operation.startsWith('EdgeFinish') ? 'BreakRim' : operation === 'EditHolePattern' ? 'Mounts' : 'Resize';
        while (source.includes(prefix + n)) n++;
        const edit = await runtime.edit(source, [
          ...pin,
          { kind: 'insertDeclaration', parent: node.parentId, source: `Modify ${node.name} {
  ${operation} ${prefix}${n} {
    on: ${node.name}.${selector}("#${entity}")${key ? '\n    ' + key : ''}
  }
}` },
        ], sourceName, String(pending.revision));
        if (!alive) return;
        const project = { ...documents, [sourceName]: edit.text };
        const built = await runtime.preview(project[root], root, pending.revision, project);
        const failure = built.diagnostics.find(d => d.severity === 'error');
        if (!alive || !built.model || failure) {
          await built.model?.dispose();
          if (alive) setPreview({ key: token, error: failure?.message ?? 'This edit could not be verified. Check the selected feature and its neighbors.' });
          return;
        }
        model = built.model;
        onPreview(model);
        setPreview({ key: token, edit, warnings: built.diagnostics.filter(d => d.severity === 'warning').map(d => d.message) });
      } catch (e) { if (alive) setPreview({ key: token, error: e instanceof Error ? e.message : String(e) }); }
    }, 260);
    return () => { clearTimeout(timer); alive = false; setPreview(undefined); if (model) { onPreview(null); void model.dispose(); } };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- token holds the exclusion by value
  }, [token, key, operation, selector, node, assetPath, sourceName, documents, runtime, source, entity, root, pending.revision, onPreview]);

  return key !== null && preview?.key === token ? preview : undefined;
}
