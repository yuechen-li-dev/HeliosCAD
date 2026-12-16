import type { PmiDisplayAnnotation } from '@aetheris/cad';
import type { Inspection, Panel, Result, Timing } from './bearingMount';

type Job = Result['job'];
type Props = {
  evidence?: React.ReactNode;
  job: Job;
  tools: Job['setups'][number]['tools'];
  annotations: readonly PmiDisplayAnnotation[];
  show: (panel: Panel) => void;
  inspect: (bundle: string) => void;
};

// A different tool can change feed time. Reordering those same passes changes
// selections and rapid distance, so keep the intermediate plan visible.
function Estimate({ job, timing }: { job: Job; timing: Timing }) {
  const base = job.comparison?.baseline;
  const order = job.schedule;
  const rows = [];
  if (base) rows.push({ label: 'Original tools', ...base, selections: base.passes.filter(p => p.selectsTool).length });
  if (order && !order.reason) rows.push({ label: 'Before grouping', feedMinutes: timing.feedMinutes,
    rapidMm: order.originalRapidMm, selections: order.originalSelections });
  rows.push({ label: 'Current plan', ...timing, selections: job.setups[0].process.toolChanges });
  const longest = job.manufacturing?.features.slice().sort((a, b) => b.feedMinutes - a.feedMinutes)[0];
  return <>
    <strong className="review-number">{timing.feedMinutes.toFixed(2)} min</strong> programmed feed
    <table aria-label="Program estimates">
      <thead><tr><th>Plan</th><th>Feed (min)</th><th>Rapid (m)</th><th>Selections</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.label}>
        <th scope="row">{r.label}</th><td>{r.feedMinutes.toFixed(2)}</td><td>{(r.rapidMm / 1000).toFixed(2)}</td><td>{r.selections}</td>
      </tr>)}</tbody>
    </table>
    {job.comparison && <p>Selected tools · {job.comparison.selected}</p>}
    {order?.reason && <p>{order.reason}</p>}
    {longest && <p>Largest feed time · {longest.feature || 'Shared operations'} · {longest.feedMinutes.toFixed(2)} min</p>}
    <p className="review-muted">Selections include the first tool. For a quote, add rapid time, acceleration, spindle transitions,
      tool changes, setup, handling and inspection.</p>
  </>;
}

type Requirement = { name: string; text: string };

// Use the job to enumerate obligations, including those with no display record.
// The matching model supplies the formatted callout and the authored view.
function groupRequirements(pmi: Inspection, annotations: Props['annotations']) {
  const byName = new Map(annotations.map(a => [a.name, a]));
  const groups = new Map<string, Requirement[]>();
  const add = (name: string, detail?: string) => {
    const item = byName.get(name);
    const key = item?.bundle ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push({ name, text: detail || item?.text || 'Unresolved · check source' });
  };
  for (const q of [...pmi.holes, ...pmi.controls, ...pmi.dimensions]) add(q.name || q.featureId);
  for (const datum of pmi.datums) add(datum.label, 'Datum · ' + datum.target);
  return groups;
}

export function JobReview({ evidence, job, tools, annotations, show, inspect }: Props) {
  const { process, machine, name } = job.setups[0];
  const { blank, inspection } = job.removal;
  const coverage = job.coverage[0];
  const requirements = inspection && groupRequirements(inspection, annotations);
  const notes = inspection?.notes ?? [];
  const stock = job.verification;
  const controller = job.controller;
  return <section className="job-review" aria-label="Job review">
    <div className="review-heading">
      <div><h2>Estimate and inspection</h2>
        <p>{name} · {job.material} · Blank {blank.width} × {blank.depth} × {blank.top - blank.bottom} mm</p></div>
      <span>{job.canPost ? 'Software review complete' : 'Resolve setup before posting'}</span>
    </div>
    <div className="review-columns">
      <div>
        <section>
          <h3>Time estimate <button onClick={() => show('Time')}>Time by pass →</button></h3>
          {process.timing ? <Estimate job={job} timing={process.timing}/> : <p>Feed estimate unavailable. Check the setup and coverage.</p>}
        </section>
        <section>
          <h3>Setup checks <button onClick={() => show('Tools')}>Tool list →</button></h3>
          <dl>
            <dt>Machine</dt><dd>{machine ? machine.name + ' · ' + machine.maxSlot + ' slots' : 'Unassigned'}</dd>
            <dt>Required tools</dt><dd>{tools.length ? tools.length + ' tools · highest slot T' + Math.max(...tools.map(t => t.slot)) : 'Unresolved'}</dd>
            <dt>Coverage</dt><dd>{coverage.planned} planned · {coverage.missing} missing · {coverage.blocked} blocked</dd>
            <dt>Process</dt><dd>{process.ready ? process.passes.length + ' passes checked' : 'Blocked'}</dd>
            <dt>Stock vs STEP</dt><dd>{stock?.status ?? 'Unchecked'}</dd>
            <dt>Controller replay</dt><dd>{controller ? controller.events.toLocaleString() + ' events · ' +
              (controller.stock.verified ? 'stock verified' : 'stock unverified') : 'Not run'}</dd>
          </dl>
          <button onClick={() => show('Coverage')}>Operation coverage →</button>
          {controller && <button onClick={() => show('Replay')}>Replay passes →</button>}
        </section>
        <section>
          <h3>Shop notes</h3>
          {notes.length ? <ul>{notes.map((note, i) => <li key={i}>{note.text}</li>)}</ul> : <p>No shop notes supplied.</p>}
        </section>
        {evidence}
      </div>
      <section>
        <h3>Inspection requirements · mm</h3>
        <p className="review-open">Inspection pending. Confirm methods and record actual measurements in Quality.
          Software replay cannot establish fit, finish or process capability.</p>
        {requirements?.size ? [...requirements].map(([bundle, records]) =>
          <div key={bundle} className="review-group">
            <h4>{bundle || 'Other requirements'}
              {bundle && <button aria-label={'Inspect ' + bundle + ' on part'} onClick={() => inspect(bundle)}>View on part →</button>}
            </h4>
            <dl>{records.map((r, i) => <div key={i}><dt>{r.name.split('.').at(-1)?.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt>
              <dd>{r.text}</dd></div>)}</dl>
          </div>) : <p>No inspection characteristics supplied. Review the drawing before quoting.</p>}
      </section>
    </div>
  </section>;
}
