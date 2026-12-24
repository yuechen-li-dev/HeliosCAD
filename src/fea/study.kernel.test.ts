import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { kernel } from '../test/kernel';

const cad = await kernel();
const part = (name:string) => readFileSync(new URL('../../../Aetheris/fixtures/Canonical/FEA/'+name+'.firmament',import.meta.url),'utf8');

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
