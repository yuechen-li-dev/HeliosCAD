import type { PatternProjection, SelectionDescription } from '@aetheris/cad';
import { describe, expect, it } from 'vitest';
import { freshSelectionName, isHoleWall, keyedReference, namedSelection } from './keyedSelection';

const row = (key: string, generatedIds: string[]) => ({ key, ordinal: 0, value: '', coordinates: null, stableId: null, generatedIds, span: null });
const projection = {
  version: 'firmament-patterns/1', document: 'part.firmament', revision: '1', diagnostics: [], validationLevel: 'LayoutResolvedNotBuilt',
  layouts: [{ node: 'sites', name: 'sites', elementType: 'MountSpec', kind: 'Keyed Set', rows: [row('left', ['mounts.left']), row('right', ['mounts.right'])] }],
  patterns: [{ node: 'mounts', name: 'mounts', source: 'sites', body: 'site => Drill(spec: site)', controls: [], consumers: [], readOnlyReason: null }],
} as unknown as PatternProjection;

describe('keyed hole selections', () => {
  it('finds the keyed reference of the Pattern row that generated a hole', () => {
    expect(keyedReference(projection, 'hole:Plate.mounts_right')).toBe('mounts.right');
    expect(keyedReference(projection, 'mounts.left')).toBe('mounts.left');
    expect(keyedReference(projection, 'hole:Plate.mounts_rightish')).toBeNull();
    expect(keyedReference(projection, 'Plate')).toBeNull();
  });
  it('recognises a hole wall pick and nothing else', () => {
    const wall = { topologyKind: 'Face', outputRole: null, semanticTopologyId: 'material:hole:Plate.mounts_left:wall:10@7' } as unknown as SelectionDescription;
    expect(isHoleWall(wall)).toBe(true);
    expect(isHoleWall({ ...wall, semanticTopologyId: 'compose:Plate:face:2@2' })).toBe(false);
    expect(isHoleWall({ ...wall, topologyKind: 'Edge' })).toBe(false);
  });
  it('finds the Selection naming exactly that reference', () => {
    const source = 'Model M {\n  Selection bore = mounts.left\n  Selection other = match side { Left => mounts.right }\n}';
    expect(namedSelection(source, 'mounts.left')).toBe('bore');
    expect(namedSelection(source, 'mounts.right')).toBeNull();
    expect(namedSelection('Selection a = mounts.leftover\n', 'mounts.left')).toBeNull();
  });
  it('proposes a fresh name from the key', () => {
    expect(freshSelectionName('Model M {}', 'mounts.left')).toBe('leftBore');
    expect(freshSelectionName('Selection leftBore = mounts.left', 'mounts.left')).toBe('leftBore2');
  });
});
