import { useEffect, useRef, type MutableRefObject } from 'react';
import type { Project } from './PmiMarkers';
import { rounded, snapSize, type OffsetControl } from './offsetControl';

// The projected arrow controls one scalar only. Freeze its direction and
// sensitivity on pointer down so a preview or camera refit cannot move the origin.
export function OffsetHandle({ control, projectRef }: { control: OffsetControl; projectRef: MutableRefObject<Project | null> }) {
  const { guide, rim, size, minimum, step, change } = control;
  const handle = useRef<HTMLButtonElement>(null);
  const outline = useRef<SVGPathElement>(null);
  const line = useRef<SVGLineElement>(null);
  const axis = useRef({ dx: 0, dy: -1, scale: 8 });
  const drag = useRef<{ dx: number; dy: number; scale: number; x: number; y: number; start: number } | null>(null);
  useEffect(() => {
    let frame = 0, last = '';
    const move = (p: readonly number[], d: number) => p.map((v, i) => i === guide.axis ? v + guide.sign * d : v);
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const project = projectRef.current, el = handle.current;
      if (!project || !el) return;
      const offset = size - guide.size;
      const start = project(guide.anchor);
      const tip = project(move(guide.anchor, 1));
      if (!start || !tip) return;
      const dx = tip[0] - start[0], dy = tip[1] - start[1], length = Math.hypot(dx, dy);
      const headOn = length < 1;
      const dir = headOn ? { dx: 0, dy: -1, scale: 8 } : { dx: dx / length, dy: dy / length, scale: Math.max(length, 3) };
      axis.current = dir;
      const pos = project(move(guide.anchor, offset)) ?? start;
      const x = Math.max(65, Math.min(el.parentElement!.clientWidth - 65, pos[0] + dir.dx * 74));
      const y = Math.max(36, Math.min(el.parentElement!.clientHeight - 36, pos[1] + dir.dy * 74));
      // Avoid projecting every trim segment on idle frames. Include in-plane
      // directions so a camera roll also invalidates the contour.
      const signature = [x, y, ...pos, ...start, ...tip, ...guide.anchor.flatMap((_, i) =>
        project(guide.anchor.map((v, j) => i === j ? v + 1 : v)) ?? [])].join(',');
      if (last === signature) return;
      last = signature;
      el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
      el.style.setProperty('--angle', Math.atan2(dir.dy, dir.dx) + 'rad');
      el.title = headOn ? 'Drag up to grow, down to shrink' : 'Drag along the arrow. Shift for fine steps.';
      [pos[0], pos[1], x, y].forEach((v, i) => line.current?.setAttribute(['x1','y1','x2','y2'][i], String(v)));
      if (outline.current) {
        const path = rim.map(([a,b]) => {
          const p = project(move(a, offset)), q = project(move(b, offset));
          return p && q ? `M${p[0]} ${p[1]}L${q[0]} ${q[1]}` : '';
        }).join('');
        outline.current.setAttribute('d', path);
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [guide, size, rim, projectRef]);

  return <div className="offset-guide" data-invalid={control.invalid}>
    <svg width="100%" height="100%" aria-hidden="true"><path ref={outline} /><line ref={line} /></svg>
    <button ref={handle} aria-label="Drag face to resize" type="button"
      onPointerDown={e => {
        if (e.button || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { ...axis.current, x: e.clientX, y: e.clientY, start: size };
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const delta = ((e.clientX - d.x) * d.dx + (e.clientY - d.y) * d.dy) / d.scale;
        change(Math.min(control.maximum ?? Infinity,
          snapSize(d.start + delta * (control.ratio ?? 1), e.shiftKey ? step / 10 : step, minimum)));
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onPointerCancel={() => { if (drag.current) change(drag.current.start); drag.current = null; }}
      onKeyDown={e => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.preventDefault();
        const tick = e.shiftKey ? step / 10 : step;
        change(Math.min(control.maximum ?? Infinity, snapSize(size + (e.key === 'ArrowUp' || e.key === 'ArrowRight' ? tick : -tick), tick, minimum)));
      }}>
      <span>➜</span>{control.label && control.label + ' '}{rounded(size)} mm
    </button>
  </div>;
}
