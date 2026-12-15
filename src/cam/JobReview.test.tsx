import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { JobReview } from './JobReview';
import type { Result } from './bearingMount';

const incomplete: Result['job'] = {
  material: 'Fixture', complete: false, canPost: false,
  removal: { blank: { width: 100, depth: 60, top: 12, bottom: 2 } },
  coverage: [{ planned: 1, missing: 2, blocked: 3 }],
  setups: [{ name: 'Op1', tools: [], process: { ready: false, passes: [], findings: [], toolChanges: 0 } }],
};

it('does not convert missing estimates, assignments or measurements to passing checks', () => {
  render(<JobReview job={incomplete} tools={[]} annotations={[]} show={() => {}} inspect={() => {}} />);
  const report = screen.getByRole('region', { name: 'Job review' });
  expect(report.textContent).toContain('100 × 60 × 10 mm');
  expect(report.textContent).toContain('1 planned · 2 missing · 3 blocked');
  expect(report.textContent).toContain('Feed estimate unavailable');
  expect(report.textContent).toContain('No inspection characteristics supplied');
  expect(report.textContent).not.toContain('Software review complete');
  expect(within(report).queryByRole('table')).toBeNull();
});

it('keeps an unmatched inspection requirement visible without offering an unrelated view', () => {
  const job = { ...incomplete, removal: { ...incomplete.removal, inspection: {
    holes: [{ name: 'Seat', featureId: 'MountHole' }], controls: [], dimensions: [], datums: [], notes: [],
  } } };
  render(<JobReview job={job} tools={[]} annotations={[]} show={() => {}} inspect={() => {}} />);
  expect(screen.getByText('Seat').nextElementSibling?.textContent).toContain('Unresolved');
  expect(screen.queryByText('View on part →')).toBeNull();
});
