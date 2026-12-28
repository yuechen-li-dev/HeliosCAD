import { useEffect, useRef, useState } from 'react';
import type { Aetheris } from '@aetheris/cad';
import type { ProjectSnapshot } from './projectSnapshot';
import { drawnProject } from './localProject';

type Read = Aetheris['readDxf'];
type DxfPart = Awaited<ReturnType<Read>>;

/** What a plan view cannot say: how thick the part is, and whether its dimensions should drive it. */
export function DxfImport({ file, read, onOpen, onClose }: { file: { name: string; text: string }; read: Read; onOpen: (project: ProjectSnapshot, findings: readonly string[]) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [drawing, setDrawing] = useState<DxfPart | null>(null);
  const [thickness, setThickness] = useState(''), [units, setUnits] = useState<'mm' | 'inch'>('mm'), [layer, setLayer] = useState('');
  const [use, setUse] = useState<'part' | 'outline'>('part'), [grade, setGrade] = useState(''), [back, setBack] = useState('');
  const [problems, setProblems] = useState<readonly string[]>([]), [busy, setBusy] = useState(false);
  const stem = file.name.replace(/\.[^.]+$/, '');
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal?.(); }, []);
  // Any thickness will do to learn the drawing's unit and layers.
  useEffect(() => { let live = true; read(file.text, stem, 1).then(d => live && setDrawing(d), e => live && setProblems([String(e?.message ?? e)])); return () => { live = false; }; }, [file, read, stem]);

  const unstated = drawing !== null && drawing.layers.length > 0 && drawing.millimetresPerUnit === null;
  const depth = Number(thickness), ready = drawing !== null && !busy && Number.isFinite(depth) && depth > 0;
  const submit = async () => {
    if (!ready) return;
    setBusy(true); setProblems([]);
    try {
      if (use === 'outline') { onOpen(drawnProject(file.name, file.text, depth, { layer: layer || undefined, units: unstated ? units : undefined }), []); return; }
      const part = await read(file.text, stem, depth, { layer: layer || undefined, millimetresPerUnit: unstated ? units === 'inch' ? 25.4 : 1 : undefined,
        generalTolerance: (grade || undefined) as 'm' | undefined, backDatum: back.toUpperCase() || undefined });
      if (part.source === null) { setProblems(part.problems); return; }
      const root = `${stem}.firmament`;
      onOpen({ root, documents: { [root]: part.source } }, part.findings.map(f => f.message));
    } catch (error) { setProblems([error instanceof Error ? error.message : String(error)]); }
    finally { setBusy(false); }
  };

  return <dialog ref={dialog} className="cam-help dxf-import" aria-labelledby="dxf-title" onKeyDown={e => e.stopPropagation()} onCancel={onClose} onClose={onClose}>
    <h2 id="dxf-title">Open {file.name}</h2>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <fieldset><legend>Use the drawing as</legend>
        <label><input type="radio" name="dxf-use" checked={use === 'part'} onChange={() => setUse('part')} /> A dimensioned part. Its dimensions become parameters and its tolerances requirements.</label>
        <label><input type="radio" name="dxf-use" checked={use === 'outline'} onChange={() => setUse('outline')} /> An outline at its drawn size. The source keeps reading the file.</label>
      </fieldset>
      <label>Thickness (mm) <input autoFocus inputMode="decimal" value={thickness} onChange={e => setThickness(e.target.value)} /></label>
      {unstated && <label>The drawing does not state its unit <select value={units} onChange={e => setUnits(e.target.value as 'mm' | 'inch')}><option value="mm">Millimetres</option><option value="inch">Inches</option></select></label>}
      {drawing && drawing.layers.length > 1 && <label>Layer <select value={layer} onChange={e => setLayer(e.target.value)}><option value="">All visible layers</option>{drawing.layers.map(l => <option key={l}>{l}</option>)}</select></label>}
      {use === 'part' && <>
        <label>General tolerance <select value={grade} onChange={e => setGrade(e.target.value)}><option value="">None</option>{[['f', 'fine'], ['m', 'medium'], ['c', 'coarse'], ['v', 'very coarse']].map(([k, n]) => <option key={k} value={k}>ISO 2768-{k} ({n})</option>)}</select></label>
        <label>Datum letter of the back face <input maxLength={1} pattern="[A-Za-z]" value={back} onChange={e => setBack(e.target.value.replace(/[^A-Za-z]/g, ''))} /></label>
      </>}
      {problems.length > 0 && <ul role="alert">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      <div className="dxf-actions"><button type="button" onClick={onClose}>Cancel</button><button type="submit" disabled={!ready}>{busy ? 'Reading the drawing…' : 'Open'}</button></div>
    </form>
  </dialog>;
}
