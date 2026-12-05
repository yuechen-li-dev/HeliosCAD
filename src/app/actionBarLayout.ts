import { MachinaLayoutError, resolveLayoutRows, type LayoutRow, type Rect } from 'machinalayout';

/** One action bar section as the layout sees it: its caption, and each button's text and whether it has an icon. */
export interface BarGroupMetrics { readonly id: string; readonly caption: string; readonly buttons: readonly BarButtonMetrics[] }
export interface BarButtonMetrics { readonly text: string; readonly icon: boolean }

/** How buttons are drawn: their text, or (when text does not fit) their icon, with text kept for those without one. */
export type BarStyle = 'text' | 'icon';

/** Bar metrics in px, matching the action bar's styles: buttons carry 8 px padding and a 1 px border a side, groups 8 px
 * padding and a 1 px divider; two more px a button absorb font rendering differences. */
export const BAR = { height: 44, padding: 6, groupPadding: 17, buttonPadding: 20, buttonGap: 2, more: 64, hide: 30, iconButton: 30 } as const;

/** Width of a line of bar text: measured with the bar's font where a canvas exists, estimated otherwise. */
export type MeasureText = (text: string, caption?: boolean) => number;

let canvas: CanvasRenderingContext2D | null | undefined;
export const measureBarText: MeasureText = (text, caption = false) => {
  if (canvas === undefined) {
    try { canvas = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'); } catch { canvas = null; }
  }
  if (!canvas) return text.length * (caption ? 6.4 : 6.6);
  canvas.font = caption ? '500 9.5px "Inter Variable", Inter, sans-serif' : '500 11px "Inter Variable", Inter, sans-serif';
  // Captions are uppercase with letter spacing.
  return canvas.measureText(caption ? text.toUpperCase() : text).width + (caption ? text.length * 0.76 : 0);
};

function groupWidth(group: BarGroupMetrics, measure: MeasureText, style: BarStyle) {
  const buttons = group.buttons.reduce((sum, button) => sum + (style === 'icon' && button.icon ? BAR.iconButton : Math.ceil(measure(button.text)) + BAR.buttonPadding), 0)
    + BAR.buttonGap * Math.max(0, group.buttons.length - 1);
  return Math.max(buttons, Math.ceil(measure(group.caption, true))) + BAR.groupPadding;
}

/** The bar as Machina rows: the shown groups left to right, then More (when anything overflows) and Hide at the end. */
export function actionBarRows(width: number, groups: readonly BarGroupMetrics[], overflow: boolean, measure: MeasureText, style: BarStyle = 'text'): LayoutRow[] {
  return [
    { id: 'bar', frame: { kind: 'absolute', x: 0, y: 0, width, height: BAR.height },
      arrange: { kind: 'stack', axis: 'horizontal', padding: { top: 0, right: BAR.padding, bottom: 0, left: BAR.padding } } },
    ...groups.map((group, order): LayoutRow => ({ id: `group:${group.id}`, parent: 'bar', order,
      frame: { kind: 'fixed', width: groupWidth(group, measure, style), height: BAR.height } })),
    ...(overflow ? [{ id: 'more', parent: 'bar', order: groups.length, frame: { kind: 'fixed', width: BAR.more, height: BAR.height } } satisfies LayoutRow] : []),
    // Hide sits at the far end; the space before it is whatever the groups leave.
    { id: 'spacer', parent: 'bar', order: groups.length + 1, frame: { kind: 'fill', weight: 1 } },
    { id: 'hide', parent: 'bar', order: groups.length + 2, frame: { kind: 'fixed', width: BAR.hide, height: BAR.height } },
  ];
}

export interface ActionBarLayout {
  /** Each shown group's rectangle within the bar. */
  readonly shown: readonly { readonly id: string; readonly rect: Rect }[];
  /** Groups that do not fit, offered under More in bar order. */
  readonly overflow: readonly string[];
  readonly more: Rect | null;
  readonly style: BarStyle;
}

/**
 * Fits the groups into the bar's width. Buttons first try their text; when every group does not fit, they try their
 * icons; only then do groups leave from the end, whole, into More, so a person always finds a command beside its
 * siblings. The layout compiler decides what fits: a stack whose fixed children exceed the bar is rejected with
 * `StackOverflow`. The first group stays even when it alone does not fit; it is then clipped to the bar.
 */
export function layoutActionBar(width: number, groups: readonly BarGroupMetrics[], measure: MeasureText = measureBarText): ActionBarLayout {
  const attempts: [number, BarStyle][] = [[groups.length, 'text'], ...groups.map((_, i): [number, BarStyle] => [groups.length - i, 'icon'])];
  for (const [count, style] of attempts) {
    if (count < 1) continue;
    const shown = groups.slice(0, count), overflow = count < groups.length;
    let nodes;
    try { nodes = resolveLayoutRows(actionBarRows(width, shown, overflow, measure, style), { x: 0, y: 0, width, height: BAR.height }).nodes; }
    catch (error) { if (error instanceof MachinaLayoutError && error.code === 'StackOverflow') continue; throw error; }
    return { shown: shown.map(group => ({ id: group.id, rect: nodes[`group:${group.id}`]!.rect })), style,
      overflow: groups.slice(count).map(group => group.id), more: overflow ? nodes.more!.rect : null };
  }
  const first = groups[0];
  return { style: 'icon', shown: first ? [{ id: first.id, rect: { x: BAR.padding, y: 0, width: Math.max(0, width - 2 * BAR.padding - BAR.more - BAR.hide), height: BAR.height } }] : [],
    overflow: groups.slice(1).map(group => group.id),
    more: groups.length > 1 ? { x: Math.max(0, width - BAR.padding - BAR.hide - BAR.more), y: 0, width: BAR.more, height: BAR.height } : null };
}
