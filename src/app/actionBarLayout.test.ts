import { describe, expect, it } from 'vitest';
import { BAR, layoutActionBar, type BarGroupMetrics } from './actionBarLayout';

// A fixed-width font: every character is 6 px.
const measure = (text: string) => text.length * 6;
const groups: BarGroupMetrics[] = [
  { id: 'feature', caption: 'Features', buttons: ['Hole', 'Counterbore', 'Countersink', 'Pocket', 'Extrude', 'Patterns'] },
  { id: 'finish', caption: 'Finish', buttons: ['Fillet edge', 'Chamfer edge', 'Chamfer rim', 'Fillet rim'] },
  { id: 'label', caption: 'Label', buttons: ['Label'] },
  { id: 'assembly', caption: 'Assembly', buttons: ['Mate', 'Place'] },
];

describe('action bar layout', () => {
  it('shows every group left to right when the bar is wide enough', () => {
    const layout = layoutActionBar(1400, groups, measure);
    expect(layout.overflow).toEqual([]);
    expect(layout.more).toBeNull();
    expect(layout.shown.map(group => group.id)).toEqual(['feature', 'finish', 'label', 'assembly']);
    expect(layout.shown[0]!.rect.x).toBe(BAR.padding);
    for (let i = 1; i < layout.shown.length; i++)
      expect(layout.shown[i]!.rect.x).toBe(layout.shown[i - 1]!.rect.x + layout.shown[i - 1]!.rect.width);
  });
  it('moves whole groups from the end into More, which follows the last shown group', () => {
    const layout = layoutActionBar(960, groups, measure);
    expect(layout.overflow).toEqual(['label', 'assembly']);
    const last = layout.shown.at(-1)!.rect;
    expect(layout.more!.x).toBe(last.x + last.width);
    expect(layout.more!.x + layout.more!.width).toBeLessThanOrEqual(960 - BAR.padding - BAR.hide);
  });
  it('keeps the first group even when it alone is too wide', () => {
    const layout = layoutActionBar(200, groups, measure);
    expect(layout.shown.map(group => group.id)).toEqual(['feature']);
    expect(layout.overflow).toEqual(['finish', 'label', 'assembly']);
  });
});
