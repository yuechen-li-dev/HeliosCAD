import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommandButton, shortcutFor, type HeliosCommand } from './commands';
import type { WorkspaceGate } from './gates';

const ready: WorkspaceGate = { busy: null, building: false, authoring: false, fieldsPending: false, modelCurrent: true, outlineCurrent: true };

describe('command shortcuts', () => {
  const commands: HeliosCommand[] = [
    { id: 'hole', label: 'Add hole…', surfaces: ['bar'], needs: ['idle'], shortcut: 'h', run: vi.fn() },
    { id: 'measure', label: 'Measure', surfaces: ['bar'], workbenches: ['graph', 'label'], shortcut: 'm', run: vi.fn() },
    { id: 'extrude', label: 'Extrude…', surfaces: ['bar'], shortcut: 'e', reason: 'Start a sketch-based part first.', run: vi.fn() },
  ];
  it('finds the available command for a letter in the workbench in front', () => {
    expect(shortcutFor(commands, 'H', 'graph', ready)?.id).toBe('hole');
    expect(shortcutFor(commands, 'h', 'label', ready)).toBeNull();
    expect(shortcutFor(commands, 'm', 'label', ready)?.id).toBe('measure');
    expect(shortcutFor(commands, 'h', 'graph', { ...ready, building: true })).toBeNull();
    expect(shortcutFor(commands, 'e', 'graph', ready)).toBeNull();
    expect(shortcutFor(commands, 'x', 'graph', ready)).toBeNull();
  });
  it('names the key in the button and draws the glyph it borrows', () => {
    render(<>
      <CommandButton command={{ ...commands[0]!, short: 'Hole' }} gate={ready} compact />
      <CommandButton command={{ id: 'label:datum-a', label: 'Datum A', icon: 'datum', surfaces: ['bar'], run: vi.fn() }} gate={ready} icon="only" />
    </>);
    const hole = screen.getByRole('button', { name: 'Add hole…' });
    expect(hole).toHaveAttribute('title', 'Add hole… (H)');
    expect(hole).toHaveAttribute('aria-keyshortcuts', 'H');
    expect(screen.getByRole('button', { name: 'Datum A' }).querySelector('svg')).not.toBeNull();
  });
});
