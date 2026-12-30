import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { StepInspection } from './StepInspection';

const source = { path: 'supplier.step', sha256: 'a'.repeat(64), evidence: '' };

it('separates the exporter from the CAD system and shows each defect once', () => {
  const message = 'surf-pcurve-invalid:coedge=19:end-orientation';
  render(<StepInspection asset={{ ...source, exporter: 'Example translator', originatingSystem: ' ',
    qualification: { status: 'Degraded', geometryStatus: 'Degraded', displayedFaces: 6, boundFaces: 6, displayStatus: 'Complete',
      maximumEndpointGapMillimetres: .005, sourceDistanceAccuracyMillimetres: .000001,
      tolerances: [{ code: 'tolerant-endpoints', message: 'A vertex gap remains.' }],
      reasons: [{ code: 'invalid-pcurve', message }, { code: 'pcurve-recovery-failed', message }] } }} />);
  expect(screen.getByText('Example translator')).toBeVisible();
  expect(screen.getByText('Not declared')).toBeVisible();
  expect(screen.getByText('0.001 µm')).toBeVisible();
  expect(screen.getByText('5 µm')).toBeVisible();
  expect(screen.getByText('6 / 6 · Complete')).toBeVisible();
  fireEvent.click(screen.getByText('Trim endpoint mismatches (1)'));
  expect(screen.getByText(message)).toBeVisible();
});

it('does not infer geometry quality from header fields', () => {
  render(<StepInspection asset={{ ...source, originatingSystem: 'Example CAD', qualification: null }} />);
  expect(screen.getByText('Example CAD')).toBeVisible();
  expect(screen.getByText('Not assessed')).toBeVisible();
  expect(screen.queryByText('Geometry checks')).toBeNull();
});

it('distinguishes the rechecked export from its original import and keeps supplier findings', () => {
  render(<StepInspection asset={{ ...source,
    originalQualification: { status: 'Qualified', geometryStatus: 'Qualified',
      repairs: [{ code: 'rebuilt', message: 'Recovered an original trim.' }] },
    qualification: { status: 'Qualified', geometryStatus: 'Qualified', displayedFaces: 12, boundFaces: 12, displayStatus: 'Complete' } }} />);
  expect(screen.getByText('Original STEP')).toBeVisible();
  expect(screen.getByText('Revised STEP')).toBeVisible();
  expect(screen.getByText('12 / 12 · Complete')).toBeVisible();
  fireEvent.click(screen.getByText('Original repairs (1)'));
  expect(screen.getByText('Recovered an original trim.')).toBeVisible();
});
