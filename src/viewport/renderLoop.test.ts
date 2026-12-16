import { describe, expect, it } from 'vitest';
import { renderLoop } from './renderLoop';

/** Manual frames: run() fires every callback scheduled before it, like one animation frame. */
function frames() {
  let queue: (() => void)[] = [];
  return {
    schedule: (frame: () => void) => { queue.push(frame); return queue.length; },
    cancel: () => { queue = []; },
    run() { const now = queue; queue = []; now.forEach(f => f()); },
    get pending() { return queue.length; },
  };
}

describe('renderLoop', () => {
  it('keeps one loop while damping even when update() invalidates (OrbitControls emits change)', () => {
    const clock = frames();
    let draws = 0, moving = 30;
    const loop = renderLoop(() => { const still = moving-- > 0; if (still) loop.invalidate(); return still; }, () => draws++, clock.schedule, clock.cancel);
    loop.invalidate();
    for (let i = 0; i < 40; i++) { expect(clock.pending).toBeLessThanOrEqual(1); clock.run(); }
    // One draw per moving frame; the frame where motion stops has nothing new to draw.
    expect(draws).toBe(30);
    expect(clock.pending).toBe(0);
  });

  it('coalesces invalidations into one frame and draws only when asked or moving', () => {
    const clock = frames();
    let draws = 0;
    const loop = renderLoop(() => false, () => draws++, clock.schedule, clock.cancel);
    loop.invalidate(); loop.invalidate(); loop.invalidate();
    expect(clock.pending).toBe(1);
    clock.run(); clock.run();
    expect(draws).toBe(1);
  });
});
