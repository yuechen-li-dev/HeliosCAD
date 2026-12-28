import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { kernel } from '../test/kernel';
import { studySections, replaceValues } from './StudyFields';

const cad = await kernel();
const part = (name:string) => readFileSync(new URL('../../../Aetheris/fixtures/Canonical/FEA/'+name+'.firmament',import.meta.url),'utf8');

test('study fields follow compiler spans through repeated regions and length-changing edits', async () => {
  const source = '// Vector: [0N, -100N, 0N]\n'+part('cantilever').replaceAll('\r','');
  const outline = await cad.language.outline(source,{sourceName:'custom.firmament',sourceRevision:'1'});
  const sections = studySections(outline);
  const field = (section:string,name:string) => sections.find(s=>s.title===section)!.fields.find(f=>f.name===name)!;
  const updated = replaceValues(source,new Map([
    [field('Fixed · Root','Region'),'Beam.face(-Y)'],
    [field('Cantilever','Material'),'Standard.Materials.Steel.ASTM_A36'],
    [field('Force · Tip','Vector'),'[1N, 2N, -12.75N]'],
  ]));
  expect(updated).toBe(source.replace('Beam.face(-X)','Beam.face(-Y)')
    .replace('Aluminum.6061_T6','Steel.ASTM_A36').replace('Vector: [0N, -100N, 0N]\n        }','Vector: [1N, 2N, -12.75N]\n        }'));
});

test('a solid study returns its peak, an error estimate and the stress left out at the clamp', async () => {
  const beam = await cad.solveFea(part('cantilever'));
  expect(beam.study?.status).toBe('converged');
  expect(beam.study!.error).toBeLessThan(0.05);
  // The CLI's study, with more unknowns, gives 8.306 MPa and 62.63 um.
  expect(beam.peak!.mpa/8.306).toBeCloseTo(1,1);
  expect(beam.peak!.at[0]).toBeGreaterThanOrEqual(beam.peak!.clearance*0.999);
  expect(beam.peak!.supportsMpa).toBeGreaterThan(beam.peak!.mpa);
  expect(beam.maximumDisplacement).toBeCloseTo(0.0626,3);
  // The peak is a contour site, and no site is outside the bar.
  expect(Math.max(...beam.stress.map(s=>s[3]))).toBeCloseTo(beam.peak!.mpa,6);
  for (const row of beam.displacement) for (let i=0;i<3;i++) expect(row[i]).toBeLessThanOrEqual(beam.size[i]+1e-6);
}, 120_000);

test('a solid the contour view cannot draw is sent to the CLI', async () => {
  await expect(cad.solveFea(part('Textbook/bent-rod'))).rejects.toThrow(/aetheris fea/);
}, 120_000);
