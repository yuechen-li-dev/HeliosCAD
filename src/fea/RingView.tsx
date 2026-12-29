import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { RingResult } from '@aetheris/cad';
import { renderLoop } from '../viewport/renderLoop';
import { ramp } from './contours';
import { loudest, render, tap, written, type Tap } from './sound';

const REST = 'Click the part to strike it';

/** The part, coloured by how far one tone moves it. A click strikes it there: it sounds, and swings in slow motion. */
export function RingView({ job, tone, onTone }: { job: RingResult; tone: number; onTone: (n: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const playing = useRef<AudioBufferSourceNode | null>(null);
  const view = useRef<{ paint(n: number): void; strike(hit?: Tap): void; reset(top: boolean): void } | null>(null);
  const [said, setSaid] = useState(REST);
  const [error, setError] = useState('');
  const scale = useMemo(() => loudest(job), [job]);

  useEffect(() => () => { void audio.current?.close(); audio.current = null; }, []);

  useEffect(() => {
    const area = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); }
    catch { setError('Enable WebGL to see and strike the part. Its tones are in the sidebar.'); return; }
    const scene = new THREE.Scene();
    const rest = new Float32Array(job.positions);
    const geometry = new THREE.BufferGeometry();
    const coords = new THREE.BufferAttribute(rest.slice(), 3);
    const colors = new THREE.BufferAttribute(new Float32Array(rest.length), 3);
    // The worker sends numbers as typed arrays, which setIndex would take for an attribute.
    geometry.setIndex(Array.from(job.indices)); geometry.setAttribute('position', coords); geometry.setAttribute('color', colors);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!, center = box.getCenter(new THREE.Vector3()), span = box.getSize(new THREE.Vector3()).length();
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
    const solid = new THREE.Mesh(geometry, material);
    solid.frustumCulled = false;
    scene.add(solid, new THREE.HemisphereLight(0xffffff, 0x8d95a5, 2.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(-1, -2, 3); scene.add(sun);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(span * 0.008, 20, 14), new THREE.MeshBasicMaterial({ color: 0x172239, depthTest: false }));
    dot.visible = false; dot.renderOrder = 5; scene.add(dot);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001 * span, 20 * span);
    camera.up.set(0, 0, 1);
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-label', 'Part to strike');
    area.append(canvas);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;

    // Each tone's largest motion is drawn as a twentieth of the part.
    const reach = job.shapes.map(shape => { let most = 0; for (let v = 0; v < shape.length; v += 3) most = Math.max(most, Math.hypot(shape[v], shape[v + 1], shape[v + 2])); return most || 1; });
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let swing: { start: number; share: number[] } | null = null;
    const loop = renderLoop(() => {
      const moving = controls.update();
      if (!swing) return moving;
      // The first tone swings once a second, and the others keep their ratio to it.
      const t = (performance.now() - swing.start) / 1000, share = swing.share.map((s, n) => s * Math.exp(-0.9 * t) * Math.sin(2 * Math.PI * Math.min(8, job.tones[n].hertz / job.tones[0].hertz) * t));
      const over = t > 5; const out = coords.array as Float32Array;
      out.set(rest);
      if (!over) share.forEach((s, n) => { const gain = 0.05 * span * s / reach[n], shape = job.shapes[n]; if (Math.abs(s) > 1e-3) for (let i = 0; i < out.length; i++) out[i] += gain * shape[i]; });
      coords.needsUpdate = true;
      if (over) swing = null;
      loop.invalidate();
      return true;
    }, () => renderer.render(scene, camera));
    controls.addEventListener('change', loop.invalidate);

    const stops = ramp.map(c => new THREE.Color(c));
    function paint(n: number) {
      const shape = job.shapes[n], color = new THREE.Color();
      for (let v = 0; v < shape.length; v += 3) {
        const x = Math.min(0.9999, Math.hypot(shape[v], shape[v + 1], shape[v + 2]) / reach[n]) * (stops.length - 1), i = Math.floor(x);
        color.copy(stops[i]).lerp(stops[i + 1], x - i); colors.setXYZ(v / 3, color.r, color.g, color.b);
      }
      colors.needsUpdate = true; loop.invalidate();
    }
    function strike(hit?: Tap) {
      // Nothing chosen: strike where the source does, at the nearest vertex.
      if (!hit) {
        let near = 0, best = Infinity;
        for (let v = 0; v < rest.length; v += 3) { const d = Math.hypot(rest[v] - job.strike.at[0], rest[v + 1] - job.strike.at[1], rest[v + 2] - job.strike.at[2]); if (d < best) { best = d; near = v / 3; } }
        hit = tap(job, [near], [1], job.strike.along);
      }
      dot.position.fromArray(hit.at); dot.visible = true;
      const most = Math.max(...hit.loudness.map(Math.abs)) || 1;
      if (!calm) swing = { start: performance.now(), share: hit.loudness.map((l, n) => Math.sign(l) * Math.min(1, Math.abs(l) * reach[n] / scale * 2)) };
      loop.invalidate();
      const heard = job.tones.map((t, n) => ({ t, n, l: Math.abs(hit!.loudness[n]) })).filter(x => x.l > 0.03 * most && x.l > 0.01 * scale).sort((a, b) => b.l - a.l);
      setSaid(heard.length ? 'Sounds ' + heard.slice(0, 3).map(x => `${written(x.t.note)} ${x.t.hertz.toFixed(0)} Hz`).join(', ') : 'Nearly silent: the part does not move here');
      try {
        const context = audio.current ??= new AudioContext();
        void context.resume();
        const samples = render(job, hit.loudness, scale, context.sampleRate);
        const buffer = context.createBuffer(1, samples.length, context.sampleRate);
        buffer.copyToChannel(samples, 0);
        // A second blow damps the first, as it would on the part.
        playing.current?.stop();
        const node = playing.current = context.createBufferSource();
        node.buffer = buffer; node.connect(context.destination); node.start();
      } catch { setError('This browser has no sound output. The motion still shows what the strike does.'); }
    }
    function reset(top: boolean) {
      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(top ? new THREE.Vector3(0, -0.0001, 1) : new THREE.Vector3(0.46, -1.25, 0.86), span * 3);
      camera.zoom = 1; camera.updateProjectionMatrix(); controls.update(); loop.invalidate();
    }
    function resize() {
      const w = area.clientWidth, h = area.clientHeight;
      if (!w || !h) return;
      const extent = span * Math.max(0.4, 0.6 * h / w);
      camera.left = -extent * w / h; camera.right = -camera.left; camera.top = extent; camera.bottom = -extent;
      camera.updateProjectionMatrix(); renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(w, h); loop.invalidate();
    }
    const ray = new THREE.Raycaster();
    let down: [number, number] | null = null;
    const press = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
    const release = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(2 * (e.clientX - r.left) / r.width - 1, 1 - 2 * (e.clientY - r.top) / r.height), camera);
      const hit = ray.intersectObject(solid)[0];
      if (!hit?.face || !hit.barycoord) return;
      const into = hit.face.normal.clone(); if (into.dot(ray.ray.direction) < 0) into.negate();
      // The part may be swinging; read the strike off its shape at rest.
      strike(tap(job, [hit.face.a, hit.face.b, hit.face.c], hit.barycoord.toArray(), into.toArray()));
    };
    canvas.addEventListener('pointerdown', press); canvas.addEventListener('pointerup', release);
    const observer = new ResizeObserver(resize);
    observer.observe(area); resize(); reset(false);
    view.current = { paint, strike, reset };
    return () => {
      view.current = null; observer.disconnect(); controls.dispose(); loop.dispose();
      canvas.removeEventListener('pointerdown', press); canvas.removeEventListener('pointerup', release);
      try { playing.current?.stop(); } catch { /* already over */ }
      geometry.dispose(); material.dispose(); dot.geometry.dispose(); dot.material.dispose(); renderer.dispose(); canvas.remove();
    };
  }, [job, scale]);
  useEffect(() => { view.current?.paint(tone); }, [job, scale, tone]);

  return <div className="fea-view">
    <div ref={host} className="fea-canvas" />
    <div className="fea-bar">
      <button onClick={() => view.current?.strike()}>Strike</button>
      {job.tones.map((t, n) => <button key={n} aria-pressed={tone === n} onClick={() => onTone(n)}>{written(t.note)}</button>)}
      <button onClick={() => view.current?.reset(true)}>Top</button><button onClick={() => view.current?.reset(false)}>Iso</button>
    </div>
    {error && <p role="alert" className="ring-error">{error}</p>}
    <div className="fea-key">
      <strong>Tone {tone + 1} · {job.tones[tone].hertz.toFixed(1)} Hz</strong>
      <div className="fea-ramp" style={{ background: 'linear-gradient(to right,' + ramp.join(',') + ')' }} />
      <div className="fea-ticks"><span>still</span><span>moves most</span></div>
      <small>Drill, hold or hang the part where this tone is still.</small>
    </div>
    <div className="fea-probe" role="status">{said}</div>
  </div>;
}
