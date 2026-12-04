import type { BusyState } from '../app/types';

/**
 * What a workspace command needs before it may run. Every surface (the action bar, the command palette, the graph
 * inspector, the selection actions) asks the same question through `blocked`, so a command is disabled for the same
 * reason, in the same words, wherever it appears.
 */
export type Need =
  /** No preview or authoring session is open. */
  | 'calm'
  /** No graph field edits are waiting to be applied or discarded. */
  | 'fields'
  /** No build, export or other worker operation is running. */
  | 'idle'
  /** The displayed model was built from the current source. */
  | 'built'
  /** The graph outline describes the current source. */
  | 'outline';

export interface WorkspaceGate {
  readonly busy: BusyState;
  readonly building: boolean;
  readonly authoring: boolean;
  readonly fieldsPending: boolean;
  readonly modelCurrent: boolean;
  readonly outlineCurrent: boolean;
}

/** Checked in this order: the first unmet need is the one the person is told about. */
const ORDER: readonly Need[] = ['calm', 'fields', 'idle', 'built', 'outline'];

export const NEED_REASON: Readonly<Record<Need, string>> = {
  calm: 'Apply or cancel the current preview first.',
  fields: 'Apply or discard the current graph edits first.',
  idle: 'Wait for the current build to finish.',
  built: 'Build the current source first.',
  outline: 'Updating graph controls…',
};

function unmet(gate: WorkspaceGate, need: Need): boolean {
  switch (need) {
    case 'calm': return gate.authoring;
    case 'fields': return gate.fieldsPending;
    case 'idle': return !!gate.busy || gate.building;
    case 'built': return !gate.modelCurrent;
    case 'outline': return !gate.outlineCurrent;
  }
}

/** Why the workspace cannot run something with these needs right now, or null when it can. */
export function blocked(gate: WorkspaceGate, needs: readonly Need[]): string | null {
  for (const need of ORDER) {
    if (!needs.includes(need) || !unmet(gate, need)) continue;
    if (need === 'idle' && gate.busy === 'Worker failed') return 'The build worker stopped. Restart it from the status bar.';
    return NEED_REASON[need];
  }
  return null;
}
