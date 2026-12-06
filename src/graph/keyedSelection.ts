import type { PatternProjection, SelectionDescription } from '@aetheris/cad';

/**
 * Firmament `Selection` values name one keyed hole of a Pattern (`mounts.left`) so several consumers (an entry
 * round, a diameter callout) follow the same choice. These helpers find the keyed hole behind a viewport pick and the
 * Selection that already names it.
 */

/** Whether a pick is part of a hole a keyed hole Selection can start from: its wall, or an edge of its entry loop (the
 * rim a person clicks when they mean the hole's edge). */
export function isHolePick(pick: SelectionDescription | null | undefined): pick is SelectionDescription {
  if (!pick) return false;
  // An entry edge is named for its hole (`material:hole:…:entry-edge:N`), or carries the entry loop's role when the
  // hole records only the loop.
  if (pick.topologyKind === 'Edge') return pick.outputRole === 'HoleEntryLoop' || /^material:hole:.*:entry-edge(?::|$)/.test(pick.semanticTopologyId ?? '');
  return pick.outputRole === 'HoleWallFace' || !!pick.semanticTopologyId?.startsWith('material:hole:') && /:wall:/.test(pick.semanticTopologyId);
}

/** Whether a Pattern row's generated id (`mounts.left`) is the entity a pick reports. Holes report their body-qualified
 * declaration (`hole:Plate.mounts_left`), where the keyed name is spelled with an underscore. */
function generates(id: string, entity: string): boolean {
  return [id, id.replaceAll('.', '_')].some(form => entity === form || entity.endsWith(`.${form}`) || entity.endsWith(`:${form}`));
}

/** The keyed reference (`pattern.key`) of the Pattern row that generated an entity, with the Pattern's outline node, or
 * null when no keyed Pattern did. */
export function keyedHole(projection: PatternProjection, entityId: string): { reference: string; patternNode: string } | null {
  for (const pattern of projection.patterns) {
    const layouts = projection.layouts.filter(layout => layout.name === pattern.source);
    for (const layout of layouts)
      for (const row of layout.rows)
        if (row.generatedIds.some(id => generates(id, entityId))) return { reference: `${pattern.name}.${row.key}`, patternNode: pattern.node };
  }
  return null;
}

export function keyedReference(projection: PatternProjection, entityId: string): string | null {
  return keyedHole(projection, entityId)?.reference ?? null;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The Selection declared as exactly this reference, if the source has one. */
export function namedSelection(source: string, reference: string): string | null {
  return new RegExp(`\\bSelection\\s+([A-Za-z_]\\w*)\\s*=\\s*${escape(reference)}\\s*(?:\\n|;|$)`, 'm').exec(source)?.[1] ?? null;
}

/** A Selection name not yet used in the source, from the hole's key: `leftBore`, then `leftBore2`… */
export function freshSelectionName(source: string, reference: string): string {
  const key = reference.split('.').at(-1) ?? 'hole';
  const stem = `${key.replace(/\W/g, '_').replace(/^(\d)/, '_$1')}Bore`;
  for (let i = 1; ; i++) {
    const name = i === 1 ? stem : `${stem}${i}`;
    if (!new RegExp(`\\b${escape(name)}\\b`).test(source)) return name;
  }
}
