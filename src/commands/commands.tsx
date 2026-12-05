import { blocked, type Need, type WorkspaceGate } from './gates';
import { CommandIcon, hasIcon } from './icons';

/** The editor views. Each is a workbench: the action bar offers the commands of the one in front. */
export type Workbench = 'graph' | 'source' | 'label';

/** The action bar's sections, in the order they are drawn (and kept, as room runs out): modeling first, then the Label workbench's records. */
export type CommandGroup = 'draft' | 'feature' | 'finish' | 'label' | 'assembly' | 'inspect' | 'datum' | 'size' | 'tolerance' | 'note';
export const COMMAND_GROUPS: readonly { readonly id: CommandGroup; readonly label: string }[] = [
  { id: 'draft', label: 'Draft' },
  { id: 'feature', label: 'Features' },
  { id: 'finish', label: 'Finish' },
  { id: 'inspect', label: 'Inspect' },
  { id: 'label', label: 'Label' },
  { id: 'assembly', label: 'Assembly' },
  { id: 'datum', label: 'Datums' },
  { id: 'size', label: 'Sizes' },
  { id: 'tolerance', label: 'Tolerances' },
  { id: 'note', label: 'Notes' },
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
  /** The workbenches whose action bar offers it; modeling commands by default. */
  readonly workbenches?: readonly Workbench[];
  /** The workspace conditions this command waits for. */
  readonly needs?: readonly Need[];
  /** A command-specific reason it cannot run (no Profile to extrude, no hole to pattern…), checked after the needs. */
  readonly reason?: string | null;
  /** For toggles and modes: whether it is on. */
  readonly pressed?: boolean;
  /** A single-letter key that runs it from the viewport, shown in its tooltip. */
  readonly shortcut?: string;
  /** The glyph it draws when the bar is narrow, when not its id (a Label record draws its section's glyph). */
  readonly icon?: string;
  run(): void;
}

export function unavailable(command: HeliosCommand, gate: WorkspaceGate): string | null {
  return blocked(gate, command.needs ?? []) ?? command.reason ?? null;
}

const MODELING: readonly Workbench[] = ['graph', 'source'];

/** The command a plain key press runs in this workbench, if any: available commands only. */
export function shortcutFor(commands: readonly HeliosCommand[], key: string, workbench: Workbench, gate: WorkspaceGate): HeliosCommand | null {
  const letter = key.toLowerCase();
  return commands.find(command => command.shortcut === letter && (command.workbenches ?? MODELING).includes(workbench) && !unavailable(command, gate)) ?? null;
}

export function offered(commands: readonly HeliosCommand[], surface: CommandSurface, group?: CommandGroup, workbench?: Workbench): HeliosCommand[] {
  return commands.filter(command => command.surfaces.includes(surface) && (group === undefined || command.group === group)
    && (workbench === undefined || (command.workbenches ?? MODELING).includes(workbench)));
}

/** A command as a button: disabled with its reason as the tooltip when it cannot run. `icon` draws its glyph alone (the
 * text stays its accessible name and tooltip) or before nothing: `leading` keeps the text without a glyph, so a bar
 * in text style measures as text. */
export function CommandButton({ command, gate, className, compact = false, icon = 'leading' }: {
  command: HeliosCommand; gate: WorkspaceGate; className?: string; compact?: boolean; icon?: 'only' | 'leading';
}) {
  const reason = unavailable(command, gate);
  const text = compact && command.short ? command.short : command.label;
  const glyph = icon === 'only' && hasIcon(command.icon ?? command.id);
  const hint = reason ?? command.detail;
  const named = glyph || text !== command.label;
  const key = command.shortcut ? ` (${command.shortcut.toUpperCase()})` : '';
  return <button type="button" className={[className, glyph ? 'icon-only' : ''].filter(Boolean).join(' ') || undefined} disabled={!!reason}
    aria-label={named ? command.label : undefined} aria-keyshortcuts={command.shortcut?.toUpperCase()}
    title={named ? [command.label + key, hint].filter(Boolean).join(' · ') : [hint, key.trim()].filter(Boolean).join(' ') || undefined}
    aria-pressed={command.pressed} data-command={command.id} onClick={command.run}>{glyph ? <CommandIcon id={command.icon ?? command.id} /> : text}</button>;
}
