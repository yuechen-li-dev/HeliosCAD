import { createDeusSnapshot, stepDeusMachine } from 'machinalayout/deus';
import { describe, expect, it } from 'vitest';
import { pickMachine, type PickEvent } from './pickMode';

function run(...events: PickEvent[]) {
  let snapshot = createDeusSnapshot(pickMachine, { finish: null });
  for (const event of events) snapshot = stepDeusMachine(pickMachine, snapshot, event).snapshot;
  return snapshot;
}

describe('viewport pick mode', () => {
  it('starts on auto and switches filters', () => {
    expect(run().state).toEqual(['pick', 'auto']);
    expect(run({ type: 'choose', filter: 'face' }).state).toEqual(['pick', 'face']);
  });
  it('returns to the filter a finish started from', () => {
    const picking = run({ type: 'choose', filter: 'face' }, { type: 'finish', kind: 'fillet' });
    expect(picking.state).toEqual(['pick', 'finish']);
    expect(picking.board.finish).toBe('fillet');
    const back = run({ type: 'choose', filter: 'face' }, { type: 'finish', kind: 'fillet' }, { type: 'finish', kind: 'chamfer' }, { type: 'done' });
    expect(back.state).toEqual(['pick', 'face']);
    expect(back.board.finish).toBeNull();
    expect(back.stack).toEqual([]);
  });
  it('ignores a filter choice while finishing: the finish must end first', () => {
    const snapshot = run({ type: 'finish', kind: 'chamfer' }, { type: 'choose', filter: 'face' });
    expect(snapshot.state).toEqual(['pick', 'finish']);
    expect(snapshot.board.finish).toBe('chamfer');
  });
  it('measures from a filter and returns to it; a finish does not start inside a measurement', () => {
    expect(run({ type: 'choose', filter: 'edge' }, { type: 'measure' }).state).toEqual(['pick', 'measure']);
    expect(run({ type: 'choose', filter: 'edge' }, { type: 'measure' }, { type: 'finish', kind: 'fillet' }).state).toEqual(['pick', 'measure']);
    const back = run({ type: 'choose', filter: 'edge' }, { type: 'measure' }, { type: 'done' });
    expect(back.state).toEqual(['pick', 'edge']);
    expect(back.stack).toEqual([]);
  });
});
