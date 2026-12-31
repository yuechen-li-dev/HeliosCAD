import { useState } from 'react';
import type { StepHolePattern } from '@aetheris/cad';
import type { AuthoringProps } from './AuthoringPanel';
import { useStepResize, type OffsetTarget } from './StepOffsetPanel';
import { geometryOnly } from './importedEdgeFinish';
import { rounded } from '../viewport/offsetControl';

export interface HolePatternTarget extends Pick<OffsetTarget, 'entity' | 'node' | 'assetPath'> {
  pattern: StepHolePattern; hasPmi: boolean; tolerance: number;
}

type Field = { key: string; label: string; value: number; unit: 'mm' | 'deg' | '' };

export function StepHolePatternPanel(props: AuthoringProps & { target: HolePatternTarget }) {
  const { target } = props;
  const { pattern: p, node } = target;
  const [draft, setDraft] = useState<Record<string,string>>({});
  const [exclude, setExclude] = useState(() => geometryOnly(node));
  const [u, v] = ['X','Y','Z'].filter((_, i) => i !== p.axis);
  const circle = p.layout === 'Circle';
  const fields: Field[] = [];
  function add(key: string, label: string, value: number, unit: Field['unit'] = 'mm') {
    fields.push({ key, label, value: rounded(value), unit });
  }
  const rows = Number(draft.rows ?? p.rows);
  const columns = Number(draft.columns ?? p.columns);
  const count = circle ? Number(draft.count ?? p.count) : rows * columns;
  add('centerU', 'Center ' + u, p.centerU);
  add('centerV', 'Center ' + v, p.centerV);
  if (circle) {
    add('count', 'Holes', p.count, '');
    add('circleDiameter', 'Bolt circle Ø', p.circleDiameter);
    add('phase', 'Start angle', p.phase, 'deg');
  } else {
    add('columns', 'Columns · ' + u, p.columns, '');
    add('rows', 'Rows · ' + v, p.rows, '');
    if (columns > 1) add('pitchU', 'Pitch ' + u, p.pitchU);
    if (rows > 1) add('pitchV', 'Pitch ' + v, p.pitchV);
  }
  const layoutEnd = fields.length;
  add('diameter', 'Shaft diameter', p.diameter);
  if (p.profile.mouthDiameter != null) add('mouthDiameter', p.profile.family + ' diameter', p.profile.mouthDiameter);
  if (p.profile.counterboreDepth != null) add('counterboreDepth', 'Counterbore depth', p.profile.counterboreDepth);
  if (p.profile.includedAngle != null) add('includedAngle', 'Included angle', p.profile.includedAngle, 'deg');
  if (p.profile.blindDepth != null) add('blindDepth', 'Blind depth', p.profile.blindDepth);
  add('clearance', 'Keep clear', 0.1);

  let issue = '';
  const changes: string[] = [];
  for (const field of fields) {
    const { key, value, label, unit } = field;
    const text = draft[key] ?? String(value);
    const n = Number(text);
    if (!text.trim() || !Number.isFinite(n)) issue ||= 'Enter a number for ' + label + '.';
    else if (!unit && (!Number.isInteger(n) || n < 1)) issue ||= label + ' must be a positive whole number.';
    else if (unit === 'mm' && !key.startsWith('center') && n <= target.tolerance)
      issue ||= label + ' must exceed ' + target.tolerance + ' mm.';
    if (n !== value) changes.push(key + ': ' + n + unit);
  }
  if (count < (circle ? 4 : 3) || count > 128) issue ||= 'Choose ' + (circle ? 4 : 3) + ' to 128 holes.';
  const changed = changes.some(line => !line.startsWith('clearance:'));
  if (changed && target.hasPmi && !exclude) issue ||= 'Review and exclude the original annotations to preview this revision.';
  const result = useStepResize(props, target, 'EditHolePattern', issue || !changed ? null : changes.join('\n    '), exclude);
  const error = issue || result?.error?.replace(/^firmament-imported-pattern:\s*(?:Mounts\d+:\s*)?/, '');
  const render = ({key,label,value,unit}: Field) => <label key={key}>{label}{unit && ' (' + unit + ')'}
    <input inputMode={unit ? 'decimal' : 'numeric'} value={draft[key] ?? value} onFocus={e => e.target.select()}
      onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
  </label>;
  return <aside className="authoring-panel offset-panel" aria-label="Edit hole pattern">
    <header><h2>Edit hole pattern</h2><button onClick={props.onCancel}>Cancel</button></header>
    <div className="authoring-fields">
      <div className="offset-readout">
        <strong>{circle ? 'Bolt circle' : 'Grid'} · {p.count} → {Number.isInteger(count) && count > 0 ? count : '…'} holes</strong>
        <span>{'XYZ'[p.axis]} = {rounded(p.station)} mm · {p.profile.blindDepth == null ? 'Through' : 'Blind'} · STEP #{p.entity}</span>
      </div>
      <p>{circle ? 'Start angle runs from +' + u + ' toward +' + v + '.' : 'Pitch is center to center. Spacing and count change around the pattern center.'}</p>
      {fields.slice(0, layoutEnd).map(render)}
      <strong>All holes</strong>
      {fields.slice(layoutEnd).map(render)}
      {geometryOnly(node) ? <p role="note">This revision excludes source annotations.</p> :
        (target.hasPmi || exclude || /annotations|PMI|geometryOnly/i.test(error ?? '')) && <label className="imported-geometry-consent">
          <input type="checkbox" checked={exclude} onChange={e => setExclude(e.target.checked)} />
          Exclude original STEP annotations from this revision. Review and reapply the requirements.
        </label>}
    </div>
    <footer className="authoring-footer">
      <p role={error ? 'alert' : 'status'}>{error || (!changed ? 'Change the layout or hole dimensions to preview.' :
        result?.edit ? 'Preview ready · STEP rechecked' : 'Checking all holes…')}</p>
      {result?.warnings?.map((warning,i) => <p key={i}>{warning}</p>)}
      <div className="authoring-actions">
        <button onClick={() => setDraft({})}>Reset</button>
        <button className="primary" disabled={!result?.edit} onClick={() => result?.edit && props.onApply(result.edit, 'Edit hole pattern')}>Apply</button>
      </div>
    </footer>
  </aside>;
}
