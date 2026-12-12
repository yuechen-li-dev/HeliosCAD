import { describe, expect, it } from 'vitest';
import { DEFAULT_SHELL, SHELL, resolveShell } from './shellLayout';

describe('workbench layout', () => {
  it('gives the viewport most of a 1440 px workspace and keeps the bottom dock a strip', () => {
    const { rect } = resolveShell({ width: 1440, height: 800 }, DEFAULT_SHELL, 'source');
    expect(rect('viewport').width).toBeGreaterThan(rect('editor').width * 1.8);
    expect(rect('bottom').height).toBe(SHELL.bottomBar);
    expect(rect('stage').height).toBe(rect('viewport').height - SHELL.toolbar - SHELL.caption);
    expect(rect('utility').x + rect('utility').width).toBe(1440);
  });
  it('never squeezes the viewport below its minimum; the editor gives way', () => {
    const { rect, toolbarStacked } = resolveShell({ width: 900, height: 700 }, { ...DEFAULT_SHELL, ratio: { source: .6, graph: .75 } }, 'graph');
    expect(rect('viewport').width).toBeGreaterThanOrEqual(SHELL.minViewport - 1);
    expect(toolbarStacked).toBe(true);
  });
  it('gives the action bar its own band under the stage in Graph, and none in Source by default', () => {
    const graph = resolveShell({ width: 1440, height: 800 }, DEFAULT_SHELL, 'graph');
    expect(graph.rect('actionbar').height).toBe(SHELL.actionBar);
    expect(graph.rect('actionbar').y).toBe(graph.rect('stage').y + graph.rect('stage').height);
    expect(resolveShell({ width: 1440, height: 800 }, DEFAULT_SHELL, 'source').rect('actionbar').height).toBe(0);
    expect(resolveShell({ width: 1440, height: 800 }, DEFAULT_SHELL, 'source', 'label').rect('actionbar').height).toBe(SHELL.actionBar);
  });
  it('docks authoring beside the stage, under the toolbar and above the action bar, never past half the viewport', () => {
    const { rect } = resolveShell({ width: 1440, height: 800 }, DEFAULT_SHELL, 'source', 'label', true);
    expect(rect('dock').width).toBe(SHELL.dock);
    expect(rect('dock').x).toBe(rect('stage').x + rect('stage').width);
    expect(rect('dock').y).toBe(rect('stage').y);
    expect(rect('dock').height).toBe(rect('stage').height);
    expect(rect('toolbar').width).toBe(rect('viewport').width);
    const narrow = resolveShell({ width: 900, height: 700 }, DEFAULT_SHELL, 'source', 'source', true);
    expect(narrow.rect('dock').width).toBeLessThanOrEqual(narrow.rect('viewport').width / 2);
    expect(resolveShell({ width: 1440, height: 800 }, DEFAULT_SHELL, 'source').rect('dock').width).toBe(0);
  });
  it('hands the utility column to the workbench when the dock is closed', () => {
    const { rect } = resolveShell({ width: 1440, height: 800 }, { ...DEFAULT_SHELL, utilityOpen: false }, 'source');
    expect(rect('viewport').x + rect('viewport').width).toBe(1440);
  });
});
