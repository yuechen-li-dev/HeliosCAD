import { useEffect, useState } from 'react';
import type { StepPrism, StepSectionPattern } from '@aetheris/cad';
import type { AuthoringProps } from './AuthoringPanel';
import { useStepResize, type OffsetTarget } from './StepOffsetPanel';
import { geometryOnly } from './importedEdgeFinish';
import { rounded, type OffsetControl } from '../viewport/offsetControl';

export interface PrismTarget extends Pick<OffsetTarget, 'entity' | 'node' | 'assetPath'> {
  section: StepPrism; pattern?: StepSectionPattern; tolerance: number; hasPmi: boolean;
}

const labels = { height: 'Height', depth: 'Depth', width: 'Width X', length: 'Length Y', diameter: 'Diameter',
  pitchX: 'Pitch X', pitchY: 'Pitch Y', cornerRadius: 'Corner radius', centerX: 'Center X', centerY: 'Center Y' };
type Field = keyof typeof labels;
const format = (v: number) => String(rounded(v));

// Only the outline follows the pointer immediately. All shaded geometry and
// the edit transaction come from the compiled STEP revision.
function outline(x: number, y: number, z: number, width: number, length: number, r: number): OffsetControl['rim'] {
  const points: number[][] = [];
  const steps = r ? 20 : 1;
  for (let i = 0; i < 4; i++) {
    const cx = x + (i === 0 || i === 3 ? 1 : -1) * (width / 2 - r);
    const cy = y + (i < 2 ? 1 : -1) * (length / 2 - r);
    for (let j = 0; j <= steps; j++) {
      const angle = (i + j / steps) * Math.PI / 2;
      points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle), z]);
    }
  }
  return points.map((p, i) => [p, points[(i + 1) % points.length]]);
}

export function StepPrismPanel(props: AuthoringProps & { target: PrismTarget }) {
  const { target, onOffset } = props;
  const { section: f, node, pattern } = target;
  const p = f.profile, circle = p.kind === 'Circle', slot = p.kind === 'Slot';
  const name = f.boss ? 'boss' : slot ? 'slot' : 'pocket';
  const vertical = f.boss ? 'height' : 'depth';
  const fields: Field[] = [vertical];
  if (circle) fields.push('diameter');
  else fields.push('width', 'length');
  if (p.kind === 'RoundedRect') fields.push('cornerRadius');
  if (pattern?.pitchX) fields.push('pitchX');
  if (pattern?.pitchY) fields.push('pitchY');
  fields.push('centerX', 'centerY');
  const original = { height: format(f.size), depth: format(f.size), centerX: format(pattern?.centerX ?? p.x), centerY: format(pattern?.centerY ?? p.y),
    pitchX: format(pattern?.pitchX ?? 0), pitchY: format(pattern?.pitchY ?? 0),
    diameter: format(p.width), width: format(p.width), length: format(p.length), cornerRadius: format(p.radius) };
  const [values, setValues] = useState(original);
  const [removing, setRemoving] = useState(false);
  const [bores, setBores] = useState<'Keep' | 'Fill'>();
  const [active, setActive] = useState<Field>(vertical);
  const [reserve, setReserve] = useState('1');
  const [step, setStep] = useState(1);
  const [exclude, setExclude] = useState(() => geometryOnly(node));
  const minimum = Math.max(.1, 2 * target.tolerance);
  const read = (key: Field) => values[key].trim() ? Number(values[key]) : NaN;
  const size = read(vertical), w = read(circle ? 'diameter' : 'width'), l = read(circle ? 'diameter' : 'length');
  const r = circle || slot ? Math.min(w, l) / 2 : read('cornerRadius');
  const x = read('centerX'), y = read('centerY'), clear = Number(reserve);
  const floor = f.level - f.bottom - size;
  const issue = ![size,w,l,r,x,y,clear].every(Number.isFinite) ? 'Enter a number for each dimension.'
    : clear < minimum ? 'Keep at least ' + format(minimum) + ' mm clear.'
    : Math.min(w,l,size) < minimum ? 'Use dimensions of at least ' + format(minimum) + ' mm.'
    : fields.some(k => k.startsWith('pitch') && !(read(k) > 0)) ? 'Enter a positive center spacing.'
    : !f.boss && floor < clear - 1e-8 ? 'Use a depth of ' + format(f.level-f.bottom-clear) + ' mm or less to keep the requested floor.'
    : p.kind === 'RoundedRect' && (r < minimum || Math.min(w,l) - 2*r < minimum - 1e-8)
      ? 'Reduce the corner radius or widen the profile to keep a straight edge.'
    : slot && (w-l)*Math.sign(p.width-p.length) < minimum ? 'Keep the slot longer than its width and retain its direction.' : '';
  const reviewPmi = target.hasPmi && !exclude;
  const changes = fields.filter(k => read(k) !== Number(original[k]));
  const operation = removing ? (f.boss ? 'RemoveBoss' : 'RemovePocket') : (f.boss ? 'ResizeBoss' : 'ResizePocket');
  const chooseBore = removing && f.bores > 0 && !bores;
  const key = reviewPmi || chooseBore ? null
    : removing ? (bores ? 'bores: ' + bores : '')
    : issue || !changes.length ? null : [...(pattern ? ['scope: Pattern'] : []), ...changes.map(k => k + ': ' + format(read(k)) + 'mm'),
    'clearance: ' + format(clear) + 'mm'].join('\n    ');
  const result = useStepResize(props, target, operation, key, exclude);
  const error = (!removing && issue) || (reviewPmi && (removing || changes.length)
    ? 'Original annotations could be wrong after this edit. Exclude them for this revision, then reapply the requirements.'
    : '') || result?.error?.replace(/^firmament-imported-holes:\s*((?:Resize|Suppress)\d+:\s*)?/, '');
  const value = read(active);
  useEffect(() => {
    if (removing || pattern || ![w,l,r,x,y,size,value,clear].every(Number.isFinite)) { onOffset?.(null); return; }
    const center = active === 'centerX' || active === 'centerY';
    const axis = active === vertical ? 2 : active === 'length' || active === 'centerY' ? 1 : 0;
    const z = f.level + (f.boss ? size : -size);
    const limit = (Math.min(w,l)-minimum)/2;
    const anchor = [x,y,z];
    if (active === 'width' || active === 'diameter') anchor[0] += w/2;
    if (active === 'length') anchor[1] += l/2;
    if (active === 'cornerRadius') { anchor[0] += w/2-r; anchor[1] += l/2; }
    const lower = center ? -Infinity : p.kind === 'RoundedRect' && (active === 'width' || active === 'length')
      ? 2*r + minimum : minimum;
    const upper = active === 'depth' ? f.level-f.bottom-clear : active === 'cornerRadius' ? limit : Infinity;
    onOffset?.({
      guide: { anchor, axis, sign: active === 'depth' || active === 'cornerRadius' ? -1 : 1, size: value },
      label: labels[active], size: value, minimum: lower, maximum: Math.max(lower,Math.floor(upper / (step/10)+1e-8)*(step/10)),
      ratio: !center && axis !== 2 && active !== 'cornerRadius' ? 2 : 1,
      step, invalid: !!error, rim: outline(x,y,z,w,l,Math.max(0,Math.min(r,w/2,l/2))),
      change: v => setValues(prev => ({ ...prev, [active]: format(v) })),
    });
    return () => onOffset?.(null);
  }, [active, clear, error, f, l, minimum, onOffset, p.kind, pattern, r, removing, size, step, value, vertical, w, x, y]);

  const title = (removing ? 'Remove ' : 'Edit ') + name + (pattern ? ' pattern' : '');
  const boreLabel = f.bores === 1 ? 'bore' : 'all ' + f.bores + ' bores';
  return <aside className="authoring-panel offset-panel" aria-label={title}>
    <header><h2>{title} · {p.kind === 'RoundedRect' ? 'Rounded rectangle' : p.kind === 'Rect' ? 'Rectangle' : p.kind}</h2>
      <button onClick={props.onCancel}>Cancel</button></header>
    <div className="authoring-fields">
      {removing ? <>
        <div className="offset-readout">
          <span>Center · X {original.centerX}, Y {original.centerY} mm</span>
          <strong>{f.boss ? 'Lower to the surrounding face' : 'Fill flush with the surrounding face'}</strong>
          <span>{f.boss ? 'Remove' : 'Fill'} {format(f.size)} mm · {circle ? 'Ø' + original.diameter : original.width + ' × ' + original.length} mm</span>
        </div>
        {f.bores > 0 && <fieldset className="bore-options">
          <legend>What happens to the {f.bores === 1 ? 'bore' : 'bores'}?</legend>
          <label><input type="radio" name="bores" checked={bores === 'Keep'} onChange={() => setBores('Keep')} />
            <span><strong>Keep {boreLabel}</strong>Preserve position and diameter through the remaining {format(f.level-f.bottom)} mm.</span></label>
          <label><input type="radio" name="bores" checked={bores === 'Fill'} onChange={() => setBores('Fill')} />
            <span><strong>Fill {boreLabel}</strong>Close the opening through the full thickness, including the underside.</span></label>
        </fieldset>}
        {changes.length > 0 && <p>Removal uses the current part. Go back to resume your pending dimension edits.</p>}
      </> : <>
      <p className="placement-hint">{pattern ? 'All ' + pattern.members.length + ' profiles change together. Center is the midpoint of the group. Pitch is center to center.'
        : 'Select a dimension and drag the gold arrow, or type a value. Hold Shift for finer steps.'}</p>
      <div className="offset-readout"><span>{labels[active]} · mm</span>
        <strong>{original[active]} → {Number.isFinite(value) ? format(value) : '—'}</strong>
        <span>{f.boss ? 'Height above the support face' : 'Remaining floor'} · {Number.isFinite(floor) ? format(f.boss ? size : floor) + ' mm' : '—'}</span>
        {f.bores > 0 && <span>{f.bores === 1 ? 'The through bore moves' : 'Through bores move'} with the boss. Bore diameter stays fixed.</span>}
      </div>
      {fields.map(k => <label key={k} className={k === active ? 'active-dimension' : ''}>{labels[k]} (mm)
        <input inputMode="decimal" value={values[k]} onFocus={e => { setActive(k); e.target.select(); }}
          onChange={e => setValues({ ...values, [k]: e.target.value })} /></label>)}
      {!pattern && <label>Drag step<select value={step} onChange={e => setStep(Number(e.target.value))}>
        {[5,1,.5,.1,.01].map(s => <option key={s} value={s}>{s} mm</option>)}</select></label>}
      <label>Keep clear (mm)<input inputMode="decimal" value={reserve} onChange={e => setReserve(e.target.value)} /></label>
      </>}
      {geometryOnly(node) && <p role="note">This revision excludes source annotations. Review the original STEP before manufacturing.</p>}
      {!geometryOnly(node) && (target.hasPmi || exclude || !!result?.error?.match(/annotations|PMI|geometryOnly/i)) && <label className="imported-geometry-consent">
        <input type="checkbox" checked={exclude} onChange={e => setExclude(e.target.checked)} />
        Exclude original STEP annotations from the revised solid. Keep the original file for review.
      </label>}
    </div>
    <footer className="authoring-footer">
      <p role={error ? 'alert' : 'status'}>{error || (chooseBore ? 'Choose how to handle the bore to preview removal.' :
        key === null ? 'Change a dimension to preview.' :
        result?.edit ? 'Preview ready · STEP rechecked' : 'Checking the revised solid…')}</p>
      {result?.warnings?.map((warning,i) => <p key={i}>{warning}</p>)}
      <div className="authoring-actions">
        {removing ? <button onClick={() => { setRemoving(false); setBores(undefined); }}>Back to dimensions</button>
          : <>{!pattern && <button onClick={() => setRemoving(true)}>Remove {name}…</button>}
            <button onClick={() => {setValues(original);setReserve('1');}}>Reset</button></>}
        <button className="primary" disabled={!result?.edit} onClick={() => result?.edit && props.onApply(result.edit, title)}>Apply</button>
      </div>
    </footer>
  </aside>;
}
