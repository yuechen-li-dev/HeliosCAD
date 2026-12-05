import type { EdgeFinishKind } from '@aetheris/cad';
import { defineDeusMachine, transitionsFromWorkflow } from 'machinalayout/deus';
import { M } from 'machinalayout/machina';
import { useDeusMachine } from 'machinalayout/react';

/**
 * What a viewport click picks. `auto` takes the edge under the pointer and the face otherwise (Alt forces the face);
 * `face` and `edge` filter to one kind. Picking edges for a finish is a mode of its own, entered from any of these:
 * it shows only edges, lights the ones the finish builds on, and returns to the mode it came from when it ends.
 * Measuring is the other: each click adds a face or edge (two at most) and the selection card measures between them.
 */
export type PickFilter = 'auto' | 'face' | 'edge';
export type PickBoard = { finish: EdgeFinishKind | null };
export type PickEvent =
  | { type: 'choose'; filter: PickFilter }
  | { type: 'finish'; kind: EdgeFinishKind }
  | { type: 'measure' }
  | { type: 'done' };

const filters: readonly PickFilter[] = ['auto', 'face', 'edge'];

export const pickMachine = defineDeusMachine<PickBoard, PickEvent>({
  initial: ['pick', 'auto'],
  states: [...filters.map(filter => M.state(['pick', filter])), M.state(['pick', 'finish']), M.state(['pick', 'measure'])],
  transitions: transitionsFromWorkflow(M.workflow<PickBoard, PickEvent>(['pick'], ({ scope, on, push, pop, stay }) => [
    // A filter is chosen from another filter. Finishing ends first: the caller sends `done`, then `choose`.
    ...filters.map(filter => scope(filter, [
      on('choose', { to: (_, event) => ['pick', event.filter] }),
      on('finish', { do: (board, event) => { board.finish = event.kind; }, to: push('finish') }),
      on('measure', { to: push('measure') }),
    ])),
    scope('finish', [
      // Switching between fillet and chamfer keeps the mode it will return to.
      on('finish', { do: (board, event) => { board.finish = event.kind; }, to: stay() }),
      on('done', { do: board => { board.finish = null; }, to: pop() }),
    ]),
    scope('measure', [on('done', { to: pop() })]),
  ])),
});

export interface PickMode {
  /** The filter the viewport applies to a click. */
  readonly filter: PickFilter;
  /** The finish whose edges are being picked, or null. */
  readonly finishing: EdgeFinishKind | null;
  /** Whether clicks collect faces and edges to measure between. */
  readonly measuring: boolean;
  choose(filter: PickFilter): void;
  startFinish(kind: EdgeFinishKind): void;
  endFinish(): void;
  startMeasure(): void;
  endMeasure(): void;
}

export function usePickMode(): PickMode {
  const pick = useDeusMachine(pickMachine, () => ({ finish: null }));
  const finishing = pick.state[1] === 'finish' ? pick.board.finish : null;
  const measuring = pick.state[1] === 'measure';
  const filter = finishing ? 'edge' : measuring ? 'auto' : pick.state[1] as PickFilter;
  // A mode starts from a filter: the other mode ends first.
  return {
    filter, finishing, measuring,
    choose: next => { if (finishing || measuring) pick.dispatch({ type: 'done' }); pick.dispatch({ type: 'choose', filter: next }); },
    startFinish: kind => { if (measuring) pick.dispatch({ type: 'done' }); pick.dispatch({ type: 'finish', kind }); },
    endFinish: () => { if (finishing) pick.dispatch({ type: 'done' }); },
    startMeasure: () => { if (finishing) pick.dispatch({ type: 'done' }); if (!measuring) pick.dispatch({ type: 'measure' }); },
    endMeasure: () => { if (measuring) pick.dispatch({ type: 'done' }); },
  };
}
