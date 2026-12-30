import { describe, expect, it } from 'vitest';
import { pickPixel } from './pickPixel';

describe('viewport picking', () => {
  // B01 in the 10,000-box Top view. A box spans only 1.54 CSS pixels.
  const rect = { left: 443.359375, top: 88, width: 860.625, height: 787 };
  const camera = { width: 861, height: 787 };
  const release = { pointerId: 1, clientX: 621.6882934570312, clientY: 706.2046508789062, timeStamp: 100 };
  const click = { pointerId: 1, clientX: 621, clientY: 706, timeStamp: 101 };

  it('casts the same ray for a fractional release and its integer click', () => {
    const point = pickPixel(click, release, rect, camera);
    expect(point).toEqual(pickPixel(release, null, rect, camera));
    expect(point[0]).toBeCloseTo(178.328918457 * 861 / 860.625, 6);
    expect(point[1]).toBeCloseTo(618.204650879, 6);
  });

  it('ignores stale, unrelated and already precise releases', () => {
    for (const event of [{ ...click, pointerId: 2 }, { ...click, timeStamp: 800 }, { ...click, clientX: 620 },
      { ...click, clientY: 706.1 }, { ...click, pointerId: undefined }])
      expect(pickPixel(event, release, rect, camera)).toEqual(pickPixel(event, null, rect, camera));
  });
});
