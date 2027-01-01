import { useState } from 'react';
import { geometryOnly, releasedPmi, type ImportedDeclaration, type SourceExclusion } from './importedEdgeFinish';

/** The STEP requirement that refused an edit, by the kernel's own message. */
export function contradictedRequirement(error: string | undefined): { entity: string; text: string } | null {
  const found = /Source ([a-z ]+ (#\d+)(?: '[^']*')?) (.+?)\s*(?:To drop one requirement|$)/s.exec(error ?? '');
  return found ? { entity: found[2]!, text: found[1]! } : null;
}
const aboutSource = (error: string | undefined) => !!error && /pmi-|PMI|annotations/i.test(error);

export function useSourceRequirements(node: ImportedDeclaration) {
  const [exclusion, setExclusion] = useState<SourceExclusion>(() => ({ all: geometryOnly(node), release: releasedPmi(node) }));
  return { exclusion, setExclusion, kept: !geometryOnly(node) };
}

/** Shown only when a requirement of the source stands in the way, or one has been left out. */
export function SourceRequirements({ state, error }: { state: ReturnType<typeof useSourceRequirements>; error: string | undefined }) {
  const { exclusion, setExclusion, kept } = state;
  if (!kept) return <p role="note">This revision leaves out every source annotation. Keep the original STEP for review.</p>;
  const conflict = contradictedRequirement(error);
  if (!conflict && !exclusion.all && !exclusion.release.length && !aboutSource(error)) return null;
  return <div className="source-requirements">
    {exclusion.release.length > 0 && <p role="note">Left out: {exclusion.release.join(', ')}. Restate {exclusion.release.length > 1 ? 'them' : 'it'} on the exported part.</p>}
    {conflict && !exclusion.all && <button type="button" onClick={() => setExclusion({ ...exclusion, release: [...exclusion.release, conflict.entity] })}>
      Leave out {conflict.text}, keep the rest</button>}
    <label className="imported-geometry-consent"><input type="checkbox" checked={exclusion.all} onChange={e => setExclusion({ ...exclusion, all: e.target.checked })} />
      Leave out every annotation of the original STEP</label>
  </div>;
}

/** The refusal without codes and source-language advice; the buttons above say what can be done. */
export const plainRefusal = (error: string | undefined) => error?.replace(/^(?:[a-z0-9]+(?:-[a-z0-9]+)+:\s*)+/, '').replace(/\s*To drop one requirement.*$/s, '');
