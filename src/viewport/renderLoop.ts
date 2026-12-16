/**
 * An on-demand render loop: at most one frame is ever pending. `invalidate` asks for a frame;
 * `update` advances the controls and says whether they are still moving (damping), which keeps
 * the loop going. `update` may itself call `invalidate` (OrbitControls emits 'change' from
 * update()), and that must not start a second loop.
 */
export function renderLoop(update: () => boolean, draw: () => void,
  schedule: (frame: () => void) => number = requestAnimationFrame, cancel: (id: number) => void = cancelAnimationFrame) {
  let dirty = true;
  let pending = 0;
  const frame = () => {
    pending = 0;
    const moving = update();
    if (dirty || moving) draw();
    dirty = false;
    if (moving && !pending) pending = schedule(frame);
  };
  return {
    invalidate() { dirty = true; if (!pending) pending = schedule(frame); },
    dispose() { if (pending) cancel(pending); pending = 0; },
  };
}
