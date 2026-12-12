import { useEffect, useMemo, useRef, useState } from 'react';
import { COMMAND_GROUPS, CommandButton, offered, type HeliosCommand, type Workbench } from '../commands/commands';
import type { WorkspaceGate } from '../commands/gates';
import { BAR, layoutActionBar, measureBarText, type BarStyle, type MeasureText } from './actionBarLayout';
import { hasIcon } from '../commands/icons';

/**
 * The modeling commands, grouped, under the viewport (a CATIA-style action bar). It draws the same commands the
 * palette and the graph inspector offer, disabled for the same reasons. Groups are placed by the layout compiler at
 * the bar's width; groups that do not fit move, whole, under More. What applies to the current selection is drawn
 * beside the bar by the selection actions, not here.
 */
export function ActionBar({ commands, gate, width, onHide, measure = measureBarText, workbench = 'graph' }: {
  commands: readonly HeliosCommand[]; gate: WorkspaceGate; width: number; onHide(): void; measure?: MeasureText; workbench?: Workbench;
}) {
  const groups = COMMAND_GROUPS.map(group => ({ ...group, items: offered(commands, 'bar', group.id, workbench) })).filter(group => group.items.length);
  const metrics = groups.map(group => ({ id: group.id, caption: group.label, buttons: group.items.map(item => ({ text: item.short ?? item.label, icon: hasIcon(item.icon ?? item.id) })) }));
  const key = JSON.stringify(metrics);
  const layout = useMemo(() => layoutActionBar(width, metrics, measure), [width, key, measure]); // eslint-disable-line react-hooks/exhaustive-deps
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !moreRef.current?.contains(event.target as Node)) {
        // Esc closes the menu and nothing else: it does not also back out of the workspace's current step.
        if (event instanceof KeyboardEvent) event.stopPropagation();
        setMoreOpen(false);
      }
    };
    addEventListener('pointerdown', close, true); addEventListener('keydown', close, true);
    return () => { removeEventListener('pointerdown', close, true); removeEventListener('keydown', close, true); };
  }, [moreOpen]);
  useEffect(() => { if (!layout.overflow.length) setMoreOpen(false); }, [layout.overflow.length]);
  const group = (id: string) => groups.find(g => g.id === id)!;
  // The More menu always has room for text.
  const draw = (id: string, style?: React.CSSProperties, run?: () => void, look: BarStyle = 'text') => {
    const { label, items } = group(id);
    return <div key={id} className="action-group" role="group" aria-label={label} style={style}>
      <small aria-hidden="true">{label}</small>
      <div>{items.map(command => <CommandButton key={command.id} command={run ? { ...command, run: () => { run(); command.run(); } } : command} gate={gate}
        compact icon={look === 'icon' ? 'only' : 'leading'} />)}</div>
    </div>;
  };
  return <nav className="action-bar" aria-label="Modeling commands" style={{ height: BAR.height }}>
    {layout.shown.map(({ id, rect }) => draw(id, { position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }, undefined, layout.style))}
    {layout.more && <div ref={moreRef} className="action-more" style={{ position: 'absolute', left: layout.more.x, top: 0, width: layout.more.width, height: BAR.height }}>
      <button type="button" aria-expanded={moreOpen} aria-haspopup="true" title={`More: ${layout.overflow.map(id => group(id).label).join(', ')}`}
        onClick={() => setMoreOpen(open => !open)}>More ▾</button>
      {moreOpen && <div className="action-more-menu" role="menu" aria-label="More modeling commands">
        {layout.overflow.map(id => draw(id, undefined, () => setMoreOpen(false)))}
      </div>}
    </div>}
    <button type="button" className="action-bar-hide" style={{ position: 'absolute', right: BAR.padding, top: (BAR.height - 24) / 2 }}
      title="Hide the modeling commands · Ctrl+Shift+B" aria-label="Hide modeling commands" onClick={onHide}>×</button>
  </nav>;
}
