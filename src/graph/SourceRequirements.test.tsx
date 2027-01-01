import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { contradictedRequirement, plainRefusal, SourceRequirements, useSourceRequirements } from './SourceRequirements';

const refusal = "pmi-edit-contradicts-source: pmi-edit-contradicts-source: Source dimensional size #270 'thickness' states a size that the edit changes: it was 20.828 mm and would become 22.828 mm. To drop one requirement and keep the rest, list it in releasePmi on the InlineStep.";

it('names the requirement and both values, without the source-language advice', () => {
  expect(contradictedRequirement(refusal)).toEqual({ entity: '#270', text: "dimensional size #270 'thickness'" });
  expect(plainRefusal(refusal)).toBe("Source dimensional size #270 'thickness' states a size that the edit changes: it was 20.828 mm and would become 22.828 mm.");
  expect(contradictedRequirement('The edge between #1 and #2 would shrink to nothing.')).toBeNull();
});

it('leaves out one requirement, or all, and says which', () => {
  const seen: unknown[] = [];
  function Panel({ error }: { error?: string }) { const state = useSourceRequirements({ id: 'part', fields: [] }); seen.push(state.exclusion); return <SourceRequirements state={state} error={error} />; }
  const view = render(<Panel />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  view.rerender(<Panel error={refusal} />);
  act(() => { fireEvent.click(screen.getByRole('button', { name: /Leave out dimensional size #270/ })); });
  expect(seen.at(-1)).toEqual({ all: false, release: ['#270'] });
  view.rerender(<Panel />);
  expect(screen.getByRole('note').textContent).toContain('Left out: #270');
  act(() => { fireEvent.click(screen.getByRole('checkbox')); });
  expect(seen.at(-1)).toEqual({ all: true, release: ['#270'] });
});
