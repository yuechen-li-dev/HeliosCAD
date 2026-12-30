import type { StepAsset, StepFinding } from '@aetheris/cad';

function microns(mm?: number | null) {
  if (mm == null || !Number.isFinite(mm)) return 'Unknown';
  const value = mm * 1000;
  return value > 0 && value < 0.0001 ? '< 0.0001 µm' : Number(value.toPrecision(4)) + ' µm';
}

function geometryGroups(q: StepAsset['qualification']) {
  // Recovery and validation can both report the same coedge. Count each finding once.
  const groups = new Map<string, StepFinding[]>();
  const unique = new Set<string>();
  for (const item of [...q?.reasons ?? [], ...q?.displayReasons ?? []]) {
    if (unique.has(item.message)) continue;
    unique.add(item.message);
    let title = 'Other geometry checks';
    if (item.message.startsWith('surf-pcurve-invalid:')) {
      if (item.message.includes(':uv-loop-closure=')) title = 'Open surface loops';
      else if (item.message.endsWith(':orientation') || item.message.endsWith(':end-orientation')) title = 'Trim endpoint mismatches';
      else title = 'Surface trim checks';
    }
    const group = groups.get(title) ?? [];
    group.push(item);
    groups.set(title, group);
  }
  return [...groups];
}

function Findings({ title, items }: { title: string; items: readonly StepFinding[] }) {
  if (!items.length) return null;
  return <details className="step-findings">
    <summary>{title} ({items.length})</summary>
    <ul>{items.map((item, index) => <li key={index}>{item.message}</li>)}</ul>
  </details>;
}

export function StepInspection({ asset }: { asset: StepAsset }) {
  const q = asset.qualification;
  const original = asset.originalQualification;
  const findings = geometryGroups(q);
  const gaps = q?.tolerances ?? [];
  return <div className="step-inspection">
    <dl className="identity-list">
      <dt>Asset</dt><dd>{asset.path}</dd>
      <dt title="Originating system as reported in the STEP header">CAD system</dt><dd>{asset.originatingSystem?.trim() || 'Not declared'}</dd>
      <dt>Exporter</dt><dd>{asset.exporter?.trim() || 'Not declared'}</dd>
      {asset.organization?.trim() && <><dt>Organization</dt><dd>{asset.organization.trim()}</dd></>}
      {original && <><dt>Original STEP</dt><dd>{original.geometryStatus}</dd></>}
      <dt>{original ? 'Revised STEP' : 'Geometry'}</dt><dd>{q?.geometryStatus ?? 'Not assessed'}</dd>
      {q?.displayedFaces != null && <><dt>Faces drawn</dt><dd>{q.displayedFaces} / {q.boundFaces} · {q.displayStatus}</dd></>}
    </dl>
    {original && <>
      <Findings title="Original gaps" items={original.tolerances ?? []} />
      <Findings title="Original repairs" items={original.repairs ?? []} />
      <Findings title="Original findings" items={original.reasons ?? []} />
    </>}
    {q && <div className={gaps.length || findings.length ? 'step-review flagged' : 'step-review'}>
      <strong>{gaps.length || findings.length ? 'Review geometry' : 'Geometry checks'}</strong>
      <dl className="identity-list">
        <dt>Declared accuracy</dt><dd>{q.sourceDistanceAccuracyMillimetres == null ? 'Not declared' : microns(q.sourceDistanceAccuracyMillimetres)}</dd>
        {!!q.maximumEndpointGapMillimetres && <><dt>Max vertex gap</dt><dd>{microns(q.maximumEndpointGapMillimetres)}</dd></>}
        {q.pcurveEvidence && <><dt>Max trim deviation</dt><dd>{microns(q.pcurveEvidence.maximumReconstructionDeviation)}</dd></>}
      </dl>
      {gaps.length > 0 && <p>Gaps were retained. Check critical dimensions against the supplier drawing.</p>}
      <Findings title="Measured gaps" items={gaps} />
      {findings.map(([title, items]) => <Findings key={title} title={title} items={items} />)}
      <Findings title="Import repairs" items={q.repairs ?? []} />
    </div>}
    <details className="step-findings section-note"><summary>Source details</summary>
      <p>System and exporter come from the STEP header. The exporter alone does not identify the modeling kernel.</p>
      SHA-256 (UTF-8 text)<br /><code>{asset.sha256}</code>
    </details>
  </div>;
}
