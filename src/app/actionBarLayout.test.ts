import { describe, expect, it } from 'vitest';
import { BAR, layoutActionBar, type BarGroupMetrics } from './actionBarLayout';

// A fixed-width font: every character is 6 px.
const measure = (text: string) => text.length * 6;
const buttons = (icon: boolean, ...texts: string[]) => texts.map(text => ({ text, icon }));
const groups: BarGroupMetrics[] = [
  { id: 'feature', caption: 'Features', buttons: buttons(true, 'Hole', 'Counterbore', 'Countersink', 'Pocket', 'Extrude', 'Patterns') },
  { id: 'finish', caption: 'Finish', buttons: buttons(true, 'Fillet edge', 'Chamfer edge', 'Chamfer rim', 'Fillet rim') },
  { id: 'label', caption: 'Label', buttons: buttons(true, 'Label') },
  { id: 'assembly', caption: 'Assembly', buttons: buttons(true, 'Mate', 'Place') },
];

describe('action bar layout', () => {
  it('shows every group, as text, left to right when the bar is wide enough', () => {
    const layout = layoutActionBar(1400, groups, measure);
    expect(layout.style).toBe('text');
    expect(layout.overflow).toEqual([]);
    expect(layout.more).toBeNull();
    expect(layout.shown.map(group => group.id)).toEqual(['feature', 'finish', 'label', 'assembly']);
    expect(layout.shown[0]!.rect.x).toBe(BAR.padding);
    for (let i = 1; i < layout.shown.length; i++)
      expect(layout.shown[i]!.rect.x).toBe(layout.shown[i - 1]!.rect.x + layout.shown[i - 1]!.rect.width);
  });
  it('switches to icons before moving any group under More', () => {
    const layout = layoutActionBar(700, groups, measure);
    expect(layout.style).toBe('icon');
    expect(layout.overflow).toEqual([]);
    expect(layout.shown[0]!.rect.width).toBe(6 * BAR.iconButton + 5 * BAR.buttonGap + BAR.groupPadding);
  });
  it('keeps text for buttons without an icon', () => {
    const labels: BarGroupMetrics[] = [groups[0]!, { id: 'datum', caption: 'Datums', buttons: buttons(false, 'Datum') }];
    const layout = layoutActionBar(330, labels, measure);
    expect(layout.style).toBe('icon');
    expect(layout.shown.find(group => group.id === 'datum')!.rect.width).toBe(5 * 6 + BAR.buttonPadding + BAR.groupPadding);
  });
  it('moves whole groups from the end into More when even icons do not fit, More following the last shown group', () => {
    const layout = layoutActionBar(340, groups, measure);
    expect(layout.style).toBe('icon');
    expect(layout.overflow).toEqual(['finish', 'label', 'assembly']);
    const last = layout.shown.at(-1)!.rect;
    expect(layout.more!.x).toBe(last.x + last.width);
    expect(layout.more!.x + layout.more!.width).toBeLessThanOrEqual(340 - BAR.padding - BAR.hide);
  });
  it('keeps the first group, clipped, when it alone is too wide', () => {
    const layout = layoutActionBar(200, groups, measure);
    expect(layout.shown.map(group => group.id)).toEqual(['feature']);
    expect(layout.overflow).toEqual(['finish', 'label', 'assembly']);
  });
});
