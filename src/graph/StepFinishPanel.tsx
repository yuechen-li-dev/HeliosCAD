import { useState } from 'react';
import type { StepFinish, StepCircularRim } from '@aetheris/cad';
import type { AuthoringProps } from './AuthoringPanel';
import { useStepResize, type OffsetTarget } from './StepOffsetPanel';
import { geometryOnly } from './importedEdgeFinish';
import { rounded } from '../viewport/offsetControl';

export interface FinishTarget extends Pick<OffsetTarget, 'entity' | 'node' | 'assetPath'> {
  finish: StepFinish | StepCircularRim; initial?: StepFinish['kind']; tolerance: number; hasPmi: boolean;
}

export function StepFinishPanel(props: AuthoringProps & { target: FinishTarget }) {
  const { target } = props;
  const { finish, node } = target;
  const ring = 'hole' in finish ? finish : undefined;
  const add = !finish.kind;
  const initial = finish.kind ?? target.initial ?? 'Chamfer';
  const initialSize = add ? 0.5 : rounded(finish.size);
  const [kind, setKind] = useState<StepFinish['kind'] | 'Remove'>(initial);
  const [input, setInput] = useState(String(initialSize));
  const [clearance, setClearance] = useState('0.1');
  const [exclude, setExclude] = useState(() => geometryOnly(node));
  const size = rounded(Number(input)), gap = rounded(Number(clearance));
  const remove = kind === 'Remove';
  const label = kind === 'Fillet' ? 'Radius' : 'Distance';
  const connected = 'rim' in finish && finish.rim;
  const scope = ring ? ring.hole ? 'Hole entry' : 'Outer circle' : connected ? 'Complete rim' : 'Single edge';
  const location = ring
    ? 'Ø' + rounded(ring.diameter) + ' mm at (' + [ring.x, ring.y, ring.z].map(n => rounded(n)).join(', ') + ')'
    : connected ? finish.faces.length + ' connected faces' : '1 face';
  const change = remove || kind !== finish.kind || size !== rounded(finish.size);
  const issue = !remove && (![size,gap].every(Number.isFinite) || Math.min(size,gap) <= target.tolerance)
    ? 'Enter a size and clearance above the STEP tolerance of ' + target.tolerance + ' mm.'
    : change && target.hasPmi && !exclude ? 'Review and exclude the original annotations before changing the finish.' : '';
  const key = issue || !change ? null : remove ? ''
    : (add ? 'target: CircularRim\n    ' : '') + (kind === 'Fillet' ? 'radius' : 'distance') + ': ' + size + 'mm\n    clearance: ' + gap + 'mm';
  const operation = remove ? 'RemoveFinish' : add
    ? kind === 'Fillet' ? 'EdgeFinish<Fillet>' : 'EdgeFinish<Chamfer>'
    : kind === 'Fillet' ? 'ReplaceFinish<Fillet>' : 'ReplaceFinish<Chamfer>';
  const result = useStepResize(props, target, operation, key, exclude, ring?.edgeSelector ? 'Edge' : 'Face');
  const error = issue || result?.error?.replace(/^firmament-imported-finish:\s*((?:Refinish|Suppress|BreakRim)\d+:\s*)?/, '');
  const action = remove ? 'Remove ' + initial.toLowerCase() : (add ? 'Add ' : 'Change to ') + kind.toLowerCase();
  return <aside className="authoring-panel offset-panel" aria-label="Edit edge finish">
    <header><h2>{add ? 'Add finish' : 'Edit ' + initial.toLowerCase()} · {scope}</h2><button onClick={props.onCancel}>Cancel</button></header>
    <div className="authoring-fields">
      <div className="offset-readout">
        <span>STEP #{finish.entity} · {location}</span>
        <strong>{add ? 'Sharp' : initial + ' ' + initialSize + ' mm'} → {remove ? 'Sharp' : kind + (Number.isFinite(size) ? ' ' + size + ' mm' : '')}</strong>
        <span>{ring ? ring.hole ? 'Only this opening changes. The bore diameter stays fixed.' : 'All arcs of this outer circle change together.'
          : connected ? 'All sides of this rim change together at the corners.' : 'Only this edge changes.'}</span>
      </div>
      {ring?.hole && finish.kind === 'Chamfer' && <p className="placement-hint">
        This bevel may be a 90° countersink. Check the screw seat before changing it.
      </p>}
      <div className="offset-modes" role="group" aria-label="Finish type">
        {(['Fillet', 'Chamfer', 'Remove'] as const).filter(option => !add || option !== 'Remove').map(option =>
          <button key={option} aria-pressed={kind === option} onClick={() => setKind(option)}>{option}</button>)}
      </div>
      {remove ? <p className="placement-hint">Restore the sharp intersection of the surrounding faces.</p> : <>
        <label>{label} (mm)<input inputMode="decimal" value={input} onFocus={e => e.target.select()} onChange={e => setInput(e.target.value)} /></label>
        <label>Keep clear (mm)<input inputMode="decimal" value={clearance} onChange={e => setClearance(e.target.value)} /></label>
        <p>{kind === 'Fillet' ? 'The round meets both faces tangentially.' : 'The same distance is measured on each face.'}</p>
      </>}
      {geometryOnly(node) ? <p role="note">This revision excludes source annotations. Keep the original STEP for review.</p>
        : (target.hasPmi || exclude || !!error?.match(/annotations|PMI|geometryOnly/i)) && <label className="imported-geometry-consent">
          <input type="checkbox" checked={exclude} onChange={e => setExclude(e.target.checked)} />
          Exclude original STEP annotations from this revision. Review and reapply the requirements.
        </label>}
    </div>
    <footer className="authoring-footer">
      <p role={error ? 'alert' : 'status'}>{error || (!change ? 'Change the size, switch finish or choose Remove to preview.' :
        result?.edit ? 'Preview ready · STEP rechecked' : 'Checking the revised solid…')}</p>
      {result?.warnings?.map((warning,i) => <p key={i}>{warning}</p>)}
      <div className="authoring-actions">
        <button onClick={() => { setKind(initial); setInput(String(initialSize)); setClearance('0.1'); }}>Reset</button>
        <button className="primary" disabled={!result?.edit} onClick={() => result?.edit && props.onApply(result.edit, action)}>Apply</button>
      </div>
    </footer>
  </aside>;
}
