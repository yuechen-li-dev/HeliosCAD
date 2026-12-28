import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { kernel } from '../test/kernel';
import { drawnProject } from './localProject';

const text = readFileSync(new URL('../../../Aetheris/fixtures/Canonical/Profiles/bearing-plate.dxf', import.meta.url), 'utf8');

it('reads a drawing in the browser runtime, as a part and as an outline', async () => {
  const cad = await kernel();
  const part = await cad.readDxf(text, 'bearing plate', 14, { generalTolerance: 'm', backDatum: 'A' });
  expect(part.problems).toEqual([]); expect(part.millimetresPerUnit).toBe(1); expect(part.layers).toContain('CUT');
  expect(part.source).toContain('Location Hole1ToHole2 { origin: Hole1 to: Hole2 along: X dimension: hole1ToHole2 }');

  const project = drawnProject('bearing-plate.dxf', text, 14, { layer: 'CUT' });
  const build = await cad.compile(project.documents[project.root], { sourceName: project.root, projectRoot: project.root, projectDocuments: project.documents });
  expect(build.diagnostics).toEqual([]);
  const at = build.model!.mesh.definitions[0].positions, high = [0, 1, 2].map(axis => Math.max(...Array.from(at).filter((_, i) => i % 3 === axis)));
  // Its own zero is kept: the plate was drawn from (100, 50).
  expect(high.map(v => Math.round(v))).toEqual([260, 150, 14]);
}, 60_000);
