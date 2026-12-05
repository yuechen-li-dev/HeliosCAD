import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HeliosCommand } from '../commands/commands';
import type { WorkspaceGate } from '../commands/gates';
import { ActionBar } from './ActionBar';

const ready: WorkspaceGate = { busy: null, building: false, authoring: false, fieldsPending: false, modelCurrent: true, outlineCurrent: true };

function commands(run = vi.fn()): HeliosCommand[] {
  return [
    { id: 'hole', label: 'Add hole…', short: 'Hole', group: 'feature', surfaces: ['bar', 'node'], needs: ['idle'], run },
    { id: 'extrude', label: 'Extrude…', short: 'Extrude', group: 'feature', surfaces: ['bar'], reason: 'Start a sketch-based part first.', run },
    { id: 'pattern', label: 'Grid seed hole…', group: 'feature', surfaces: ['node'], run },
    { id: 'pick-fillet', label: 'Fillet an edge…', short: 'Fillet edge', group: 'finish', surfaces: ['bar'], pressed: true, run },
  ];
}

describe('action bar', () => {
  it('offers the commands of the workbench in front', () => {
    const run = vi.fn();
    const commands: HeliosCommand[] = [
      { id: 'hole', label: 'Add hole…', group: 'feature', surfaces: ['bar'], run },
      { id: 'label:datum', label: 'Datum A', group: 'datum', surfaces: ['bar'], workbenches: ['label'], run },
    ];
    const { rerender } = render(<ActionBar commands={commands} gate={ready} width={1200} measure={text => text.length * 6} onHide={() => {}} />);
    expect(screen.getByRole('button', { name: 'Add hole…' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Datum A' })).not.toBeInTheDocument();
    rerender(<ActionBar commands={commands} gate={ready} workbench="label" width={1200} measure={text => text.length * 6} onHide={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Add hole…' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Datums' })).getByRole('button', { name: 'Datum A' })).toBeInTheDocument();
  });
  it('draws icons, named by their full labels, when text does not fit', () => {
    render(<ActionBar commands={commands()} gate={ready} width={200} measure={text => text.length * 6} onHide={() => {}} />);
    const hole = screen.getByRole('button', { name: 'Add hole…' });
    expect(hole).toHaveClass('icon-only');
    expect(hole.querySelector('svg')).not.toBeNull();
    expect(hole).toHaveAttribute('title', 'Add hole…');
  });
  it('moves groups that do not fit under More and runs them from there', () => {
    const run = vi.fn();
    render(<ActionBar commands={commands(run)} gate={ready} width={120} measure={text => text.length * 6} onHide={() => {}} />);
    expect(screen.queryByRole('group', { name: 'Finish' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More ▾' }));
    const menu = screen.getByRole('menu', { name: 'More modeling commands' });
    fireEvent.click(within(menu).getByRole('button', { name: 'Fillet an edge…' }));
    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
  it('groups the bar commands under their sections and leaves the others to their surfaces', () => {
    render(<ActionBar commands={commands()} gate={ready} width={1200} measure={text => text.length * 6} onHide={() => {}} />);
    const features = screen.getByRole('group', { name: 'Features' });
    expect(within(features).getAllByRole('button').map(button => button.textContent)).toEqual(['Hole', 'Extrude']);
    expect(screen.queryByRole('button', { name: 'Grid seed hole…' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fillet an edge…' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('group', { name: 'Assembly' })).not.toBeInTheDocument();
  });
  it('names each button by its full label and explains why it cannot run', () => {
    const run = vi.fn();
    render(<ActionBar commands={commands(run)} gate={{ ...ready, building: true }} width={1200} measure={text => text.length * 6} onHide={() => {}} />);
    const hole = screen.getByRole('button', { name: 'Add hole…' });
    expect(hole).toBeDisabled();
    expect(hole).toHaveAttribute('title', 'Add hole… · Wait for the current build to finish.');
    expect(screen.getByRole('button', { name: 'Extrude…' })).toHaveAttribute('title', 'Extrude… · Start a sketch-based part first.');
    fireEvent.click(screen.getByRole('button', { name: 'Fillet an edge…' }));
    expect(run).toHaveBeenCalledOnce();
  });
});
