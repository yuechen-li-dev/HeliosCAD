import { blocked, type Need, type WorkspaceGate } from './gates';

/** The action bar's sections, in the order they are drawn. */
export type CommandGroup = 'draft' | 'feature' | 'finish' | 'label' | 'assembly' | 'inspect';
export const COMMAND_GROUPS: readonly { readonly id: CommandGroup; readonly label: string }[] = [
  { id: 'draft', label: 'Draft' },
  { id: 'feature', label: 'Features' },
  { id: 'finish', label: 'Finish' },
  { id: 'label', label: 'Label' },
  { id: 'assembly', label: 'Assembly' },
  { id: 'inspect', label: 'Inspect' },
];

/** Where a command is offered: the action bar, the selected graph node's inspector, the graph canvas's add menu, the
 * command palette. */
export type CommandSurface = 'bar' | 'node' | 'graph' | 'palette';

/**
 * One thing the workspace can do. Commands are plain records built from the workspace state on each render: a surface
 * draws the ones it offers and asks `unavailable` why one cannot run, so every surface agrees.
 */
export interface HeliosCommand {
  readonly id: string;
  readonly label: string;
  /** The action bar's compact text; the label stays the accessible name and the tooltip. */
  readonly short?: string;
  /** One line for tooltips and the palette. */
  readonly detail?: string;
  readonly group?: CommandGroup;
  readonly surfaces: readonly CommandSurface[];
  /** The workspace conditions this command waits for. */
  readonly needs?: readonly Need[];
  /** A command-specific reason it cannot run (no Profile to extrude, no hole to pattern…), checked after the needs. */
  readonly reason?: string | null;
  /** For toggles and modes: whether it is on. */
  readonly pressed?: boolean;
  run(): void;
}

export function unavailable(command: HeliosCommand, gate: WorkspaceGate): string | null {
  return blocked(gate, command.needs ?? []) ?? command.reason ?? null;
}

export function offered(commands: readonly HeliosCommand[], surface: CommandSurface, group?: CommandGroup): HeliosCommand[] {
  return commands.filter(command => command.surfaces.includes(surface) && (group === undefined || command.group === group));
}

/** A command as a button: disabled with its reason as the tooltip when it cannot run. */
export function CommandButton({ command, gate, className, compact = false }: { command: HeliosCommand; gate: WorkspaceGate; className?: string; compact?: boolean }) {
  const reason = unavailable(command, gate);
  const text = compact && command.short ? command.short : command.label;
  const hint = reason ?? command.detail;
  return <button type="button" className={className} disabled={!!reason} aria-label={text === command.label ? undefined : command.label}
    title={text === command.label ? hint : [command.label, hint].filter(Boolean).join(' · ')}
    aria-pressed={command.pressed} data-command={command.id} onClick={command.run}>{text}</button>;
}
