import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { resolveLayoutRows, type Rect as LayoutRect } from 'machinalayout';
import { M } from 'machinalayout/machina';
import { matchEnum } from 'machinalayout/match';

export type EditorMode = 'graph' | 'source';
/** The editor views; each remembers whether the action bar is shown. */
export type BarMode = 'graph' | 'source' | 'label';
export type ShellRegion = 'editor' | 'viewport' | 'toolbar' | 'stage' | 'dock' | 'actionbar' | 'caption' | 'utility' | 'bottom';
export type ShellState = { ratio: Record<EditorMode, number>; utilityOpen: boolean; bottomOpen: boolean; bottomHeight: number; actionBar: Record<BarMode, boolean> };

/** Fixed bands, in px. Everything else is resolved from the workspace rectangle. */
export const SHELL = { toolbar: 34, toolbarStacked: 62, actionBar: 44, dock: 340, caption: 27, bottomBar: 32, minViewport: 360, stackToolbarBelow: 730 } as const;
const STORE = 'helios.shell';

/** The viewport gets the room: the editor takes a modest share, more for the graph, which needs it to stay readable.
 * The action bar shows while modeling (Graph) and labeling, and stays out of the way of code (Source). */
export const DEFAULT_SHELL: ShellState = { ratio: { source: .34, graph: .44 }, utilityOpen: true, bottomOpen: false, bottomHeight: 168,
  actionBar: { graph: true, source: false, label: true } };
const RATIO_LIMITS: Record<EditorMode, readonly [number, number]> = { source: [.2, .6], graph: [.3, .75] };

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export function utilityWidth(width: number, open: boolean) { return open ? clamp(width * .19, 248, 296) : 0; }
export function bottomHeight(height: number, state: ShellState) {
  return state.bottomOpen ? clamp(state.bottomHeight, 96, Math.max(96, height - 260)) : SHELL.bottomBar;
}

/**
 * The workbench as Machina rows: editor | viewport (toolbar / stage and authoring dock / action bar / caption) beside
 * the utility dock, with the bottom dock under the workbench. The authoring dock opens beside the stage when an
 * operation is being authored outside the graph. Pure: the same bounds and state give the same rects.
 */
export function shellRows(bounds: { width: number; height: number }, state: ShellState, mode: EditorMode, bar: BarMode = mode, docked = false) {
  const utility = utilityWidth(bounds.width, state.utilityOpen), bottom = bottomHeight(bounds.height, state);
  const workbench = Math.max(0, bounds.width - utility);
  // Never squeeze the viewport below a usable width; the editor gives way first.
  const ratio = clamp(state.ratio[mode], RATIO_LIMITS[mode][0], Math.min(RATIO_LIMITS[mode][1], 1 - SHELL.minViewport / Math.max(1, workbench)));
  const viewportWidth = workbench * (1 - Math.max(0, ratio));
  const toolbar = viewportWidth < SHELL.stackToolbarBelow ? SHELL.toolbarStacked : SHELL.toolbar;
  const actionBar = state.actionBar[bar] ? SHELL.actionBar : 0;
  // The dock never takes the stage below half the viewport.
  const dock = docked ? Math.min(SHELL.dock, Math.floor(viewportWidth / 2)) : 0;
  return M.rows(M.grid('shell', { frame: { kind: 'root' }, columns: [M.trackFill(1), M.trackFixed(utility)], rows: [M.trackFill(1), M.trackFixed(bottom)] }, [
    M.cell('workbench', 0, 0, { arrange: { kind: 'grid', columns: [M.trackFill(Math.max(0, ratio)), M.trackFill(1 - Math.max(0, ratio))], rows: [M.trackFill(1)] } }, [
      M.cell('editor', 0, 0),
      M.cell('viewport', 1, 0, { arrange: { kind: 'grid', columns: [M.trackFill(1), M.trackFixed(dock)], rows: [M.trackFixed(toolbar), M.trackFill(1), M.trackFixed(actionBar), M.trackFixed(SHELL.caption)] } }, [
        M.cell('toolbar', 0, 0, { colSpan: 2 }), M.cell('stage', 0, 1), M.cell('dock', 1, 1),
        M.cell('actionbar', 0, 2, { colSpan: 2 }), M.cell('caption', 0, 3, { colSpan: 2 }),
      ]),
    ]),
    M.cell('utility', 1, 0, { rowSpan: 2 }), M.cell('bottom', 0, 1),
  ]));
}

export function resolveShell(bounds: { width: number; height: number }, state: ShellState, mode: EditorMode, bar: BarMode = mode, docked = false) {
  const nodes = resolveLayoutRows(shellRows(bounds, state, mode, bar, docked), { x: 0, y: 0, ...bounds }).nodes;
  const rect = (id: ShellRegion): LayoutRect => nodes[id].rect;
  return { rect, toolbarStacked: rect('toolbar').height > SHELL.toolbar };
}

function load(): ShellState {
  try {
    const stored = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<ShellState> | null;
    if (stored && typeof stored === 'object') return { ...DEFAULT_SHELL, ...stored, ratio: { ...DEFAULT_SHELL.ratio, ...stored.ratio },
      actionBar: { ...DEFAULT_SHELL.actionBar, ...stored.actionBar } };
  } catch { /* per-viewer convenience only */ }
  return DEFAULT_SHELL;
}

/** Absolute placement from resolved rects; regions inside the viewport are placed relative to it. */
const absolute = ({ x, y, width, height }: LayoutRect): CSSProperties => ({ position: 'absolute', left: x, top: y, width, height });

export function useShellLayout(editorMode: EditorMode = 'source', barMode: BarMode = editorMode, docked = false) {
  const ref = useRef<HTMLElement>(null);
  const [bounds, setBounds] = useState({ width: 1440, height: 800 });
  const [state, setState] = useState<ShellState>(load);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const { width, height } = element.getBoundingClientRect();
      if (width && height) setBounds({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const update = (change: (value: ShellState) => ShellState) => setState(value => {
    const next = change(value);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* per-viewer convenience only */ }
    return next;
  });
  const shell = resolveShell(bounds, state, editorMode, barMode, docked);
  const viewport = shell.rect('viewport');
  const place = (region: ShellRegion): CSSProperties => matchEnum<ShellRegion, CSSProperties>(region, {
    editor: () => absolute(shell.rect('editor')), viewport: () => absolute(viewport), utility: () => absolute(shell.rect('utility')), bottom: () => absolute(shell.rect('bottom')),
    toolbar: () => absolute({ ...shell.rect('toolbar'), x: 0, y: 0 }),
    stage: () => absolute({ ...shell.rect('stage'), x: 0, y: shell.rect('stage').y - viewport.y }),
    actionbar: () => absolute({ ...shell.rect('actionbar'), x: 0, y: shell.rect('actionbar').y - viewport.y }),
    dock: () => absolute({ ...shell.rect('dock'), x: shell.rect('dock').x - viewport.x, y: shell.rect('dock').y - viewport.y }),
    caption: () => absolute({ ...shell.rect('caption'), x: 0, y: shell.rect('caption').y - viewport.y }),
  });
  const editor = shell.rect('editor');
  const workbench = Math.max(1, bounds.width - utilityWidth(bounds.width, state.utilityOpen));
  const limits = RATIO_LIMITS[editorMode];
  return {
    ref, place, toolbarStacked: shell.toolbarStacked,
    splitter: { position: 'absolute', left: editor.x + editor.width, top: editor.y, height: editor.height } as CSSProperties,
    editorPercent: Math.round(editor.width / workbench * 100), bottomPixels: Math.round(shell.rect('bottom').height),
    utilityOpen: state.utilityOpen, bottomOpen: state.bottomOpen, actionBarOpen: state.actionBar[barMode],
    setActionBarOpen: (open: boolean | ((value: boolean) => boolean)) => update(value => ({ ...value,
      actionBar: { ...value.actionBar, [barMode]: typeof open === 'function' ? open(value.actionBar[barMode]) : open } })),
    setUtilityOpen: (open: boolean | ((value: boolean) => boolean)) => update(value => ({ ...value, utilityOpen: typeof open === 'function' ? open(value.utilityOpen) : open })),
    setBottomOpen: (open: boolean | ((value: boolean) => boolean)) => update(value => ({ ...value, bottomOpen: typeof open === 'function' ? open(value.bottomOpen) : open })),
    resizeEditor: (delta: number) => update(value => ({ ...value, ratio: { ...value.ratio, [editorMode]: clamp(value.ratio[editorMode] + delta / workbench, limits[0], limits[1]) } })),
    resizeBottom: (delta: number) => update(value => ({ ...value, bottomOpen: true, bottomHeight: clamp(value.bottomHeight - delta, 96, Math.max(96, bounds.height - 260)) })),
  };
}
