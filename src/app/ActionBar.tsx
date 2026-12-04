import { COMMAND_GROUPS, CommandButton, offered, type HeliosCommand } from '../commands/commands';
import type { WorkspaceGate } from '../commands/gates';

/**
 * The modeling commands, grouped, under the viewport (a CATIA-style action bar). It draws the same commands the
 * palette and the graph inspector offer, disabled for the same reasons. What applies to the current selection is drawn
 * beside it by the selection actions, not here.
 */
export function ActionBar({ commands, gate, onHide }: { commands: readonly HeliosCommand[]; gate: WorkspaceGate; onHide(): void }) {
  return <nav className="action-bar" aria-label="Modeling commands">
    {COMMAND_GROUPS.map(group => {
      const items = offered(commands, 'bar', group.id);
      return items.length ? <div key={group.id} className="action-group" role="group" aria-label={group.label}>
        <small aria-hidden="true">{group.label}</small>
        <div>{items.map(command => <CommandButton key={command.id} command={command} gate={gate} compact />)}</div>
      </div> : null;
    })}
    <button type="button" className="action-bar-hide" title="Hide the modeling commands · Ctrl+Shift+B" aria-label="Hide modeling commands" onClick={onHide}>×</button>
  </nav>;
}
