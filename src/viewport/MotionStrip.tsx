import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { MotionClip, MotionPose } from '@aetheris/cad';

interface Props {
  clips: readonly MotionClip[];
  /** The build the clips belong to; a new build stops playback and drops the pose. */
  revision: number;
  sample(motion: string, timeSeconds: number): Promise<MotionPose>;
  onPose(pose: MotionPose | null): void;
  /** How many built occurrences a pose moves; a pose that moves none is reported, not shown silently. */
  coverage(pose: MotionPose): number;
}

const format = (value: number, unit: string) => `${Math.abs(value) < 1e-9 ? 0 : Number(value.toFixed(unit === 'deg' ? 1 : 2))}${unit ? ` ${unit}` : ''}`;

/** Play, pause and scrub an authored Motion. The kernel samples every pose; the strip only asks for
 * one at a time, so a slow sample drops frames instead of queueing them. */
export function MotionStrip({ clips, revision, sample, onPose, coverage }: Props) {
  const [name, setName] = useState(clips[0]?.name ?? '');
  const clip = clips.find(c => c.name === name) ?? clips[0];
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pose, setPose] = useState<MotionPose | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef({ busy: false, wanted: null as number | null });

  const request = (t: number) => {
    if (!clip) return;
    const queue = pending.current;
    queue.wanted = t;
    if (queue.busy) return;
    const run = () => {
      const at = queue.wanted;
      if (at === null) return;
      queue.wanted = null;
      queue.busy = true;
      sample(clip.name, at)
        .then(next => { if (pending.current === queue) { setPose(next); onPose(next); setError(null); } })
        .catch(reason => {
          if (pending.current !== queue) return;
          setPlaying(false); setError(reason instanceof Error ? reason.message : String(reason));
        })
        .finally(() => { queue.busy = false; if (pending.current === queue && queue.wanted !== null) run(); });
    };
    run();
  };

  // Discard late replies from the previous clip, build or playback.
  const reset = () => {
    pending.current = { busy: false, wanted: null };
    setPlaying(false); setTime(0); setPose(null); onPose(null); setError(null);
  };
  const resetPlayback = useEffectEvent(reset);
  const clearPose = useEffectEvent(() => onPose(null));
  useEffect(() => { resetPlayback(); }, [revision, clip?.name]);
  useEffect(() => () => { pending.current = { busy: false, wanted: null }; clearPose(); }, []);

  // Read the starting time once. A sampled frame must never restart its own clock.
  const startAt = useEffectEvent(() => time);
  const sampleFrame = useEffectEvent(request);
  const duration = clip?.durationSeconds;
  const repeat = clip?.repeat;
  useEffect(() => {
    if (!playing || !duration) return;
    const initial = startAt();
    const from = initial >= duration ? 0 : initial;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      let t = from + Math.max(0, now - start) / 1000;
      if (t >= duration) {
        if (repeat === 'Loop') t %= duration;
        else { setTime(duration); sampleFrame(duration); setPlaying(false); return; }
      }
      setTime(t); sampleFrame(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration, repeat, clip?.name, revision]);

  if (!clip) return null;
  const units = new Map(clip.tracks.map(track => [track.jointName, track.valueDimension === 'Angle' ? 'deg' : 'mm']));
  const joints = Object.entries(pose?.state ?? {});
  const planets = clip.gearing?.followers.filter(f => /\.Planet\d+$/.test(f.joint)) ?? [];
  const together = planets.length > 1 && planets.every(p => p.relativeTo === planets[0].relativeTo &&
    pose?.state[p.joint] === pose?.state[planets[0].joint]);
  const moved = pose ? coverage(pose) : null;
  return <div className="motion-strip" role="group" aria-label="Motion" data-moved={moved ?? undefined}>
    <div className="motion-controls">
      <button className="motion-play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(p => !p)}>{playing ? '❚❚' : '▶'}</button>
      {clips.length > 1
        ? <select aria-label="Motion clip" value={clip.name} onChange={event => setName(event.target.value)}>{clips.map(c => <option key={c.name}>{c.name}</option>)}</select>
        : <strong>{clip.name}</strong>}
      <input aria-label="Motion time" type="range" min={0} max={clip.durationSeconds} step={0.001} value={time}
        onChange={event => { const t = Number(event.target.value); setPlaying(false); setTime(t); request(t); }} />
      <span className="motion-time">{time.toFixed(2)} / {clip.durationSeconds.toFixed(2)} s{clip.repeat === 'Loop' ? ' · loop' : ''}</span>
      {pose && <button className="motion-reset" title="Back to the built pose" onClick={reset}>Reset</button>}
    </div>
    {joints.length > 0 && <div className="motion-joints" aria-label="Joint values">{joints.map(([joint, value]) => {
      const follower = clip.gearing?.followers.find(f => f.joint === joint);
      if (follower || clip.gearing?.driver === joint) {
        const planet = follower && planets.includes(follower);
        if (planet && together && follower !== planets[0]) return null;
        const label = planet && together ? 'Planets' : joint.split('.').pop();
        const names = planet && together ? planets.map(p => p.joint).join(', ') : joint;
        return <span key={joint} className="driven" title={names + ' · ' + format(value, 'deg')}>
          <b>{label}</b> {Number((value / 360).toFixed(3))} rev{planet && ' relative to carrier'}
        </span>;
      }
      return <span key={joint} className={units.has(joint) ? 'driven' : undefined} title={units.has(joint) ? 'Driven by this motion' : 'Not driven by this motion'}><b>{joint}</b> {format(value, units.get(joint) ?? '')}</span>;
    })}</div>}
    {moved === 0 && pose && pose.transforms.length > 0 && <p className="motion-error" role="alert">This pose names no part of the displayed model, so nothing moves. Rebuild and try again.</p>}
    {error && <p className="motion-error" role="alert">{error}</p>}
  </div>;
}
