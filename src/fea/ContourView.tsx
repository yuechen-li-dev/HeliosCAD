import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FeaResult } from '@aetheris/cad';
import { renderLoop } from '../viewport/renderLoop';
import { contourMesh, ramp, type Field, type Site } from './contours';

export function fmt(n: number) { return n === 0 ? '0' : String(+n.toPrecision(5)); }
const title = { stress:'von Mises stress', displacement:'Total displacement' };
const unit = { stress:'MPa', displacement:'mm' };

export function ContourView({ job }: { job: FeaResult }) {
  const host = useRef<HTMLDivElement>(null);
  const mesh = useMemo(() => contourMesh(job),[job]);
  const [field,setField] = useState<Field>(mesh.stress ? 'stress' : 'displacement');
  const [deform,setDeform] = useState(false);
  const [probe,setProbe] = useState<number[]>();
  const [error,setError] = useState('');
  const active = mesh[field]!;
  const span = Math.max(...job.size);
  const max = mesh.displacement?.high.value ?? 0;
  const scale = max ? Math.max(1,Math.round(0.09*span/max)) : 0;
  const view = useRef<{ update(field: Field, gain: number): void; reset(top: boolean):void; peak():void }>(null);

  useEffect(() => {
    const area = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias:true,alpha:true }); }
    catch { setError('Enable WebGL to display the contour. The solver results are available in the sidebar.'); return; }
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,0.001*span,20*span);
    camera.up.set(0,0,1);
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-label','Interactive finite element contour');
    area.append(canvas);
    const controls = new OrbitControls(camera,canvas);
    controls.enableDamping = true;
    controls.minZoom = 0.2; controls.maxZoom = 50;
    const center = new THREE.Vector3(...job.size).multiplyScalar(0.5);
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(mesh.indices);
    const coords = new THREE.Float32BufferAttribute(mesh.positions,3);
    geometry.setAttribute('position',coords);
    const material = new THREE.MeshBasicMaterial({ vertexColors:true, side:THREE.DoubleSide, polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1 });
    const solid = new THREE.Mesh(geometry,material);
    scene.add(solid);
    const lineMaterial = new THREE.LineBasicMaterial({ color:0x172239, transparent:true, opacity:0.57 });
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry,30),lineMaterial);
    scene.add(edges);
    const ghost = new THREE.LineSegments(edges.geometry.clone(),
      new THREE.LineBasicMaterial({color:0x7a899d,transparent:true,opacity:0.6,depthWrite:false}));
    scene.add(ghost);
    // Capture the undeformed material edges once. Extracting creases after
    // exaggeration makes skinny display triangles appear as physical seams.
    const edgeCoords = edges.geometry.getAttribute('position') as THREE.BufferAttribute;
    const base = ghost.geometry.getAttribute('position');
    const edgeOffsets = Array.from({length:base.count},(_,i) =>
      mesh.displacement?.sample(new THREE.Vector3().fromBufferAttribute(base,i)).offset ?? new THREE.Vector3());
    const dot = new THREE.Mesh(new THREE.SphereGeometry(span*0.009,20,14),new THREE.MeshBasicMaterial({ color:0xffffff,depthTest:false }));
    dot.renderOrder = 5;
    dot.visible = false;
    scene.add(dot);
    const loop = renderLoop(() => controls.update(), () => renderer.render(scene,camera));
    controls.addEventListener('change',loop.invalidate);
    let field:Field, gain:number;
    function update(next:Field, factor:number) {
      field=next; gain=factor;
      ghost.visible=factor>0;
      dot.visible=false; setProbe(undefined);
      const displayed = mesh.positions.map((v,i)=>v+factor*mesh.offsets[i]);
      coords.copyArray(displayed);
      coords.needsUpdate=true;
      geometry.computeBoundingSphere();
      const color = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (color) { color.copyArray(mesh.colors[field]); color.needsUpdate=true; }
      else geometry.setAttribute('color',new THREE.Float32BufferAttribute(mesh.colors[field],3));
      edgeOffsets.forEach((v,i)=>edgeCoords.setXYZ(i,base.getX(i)+factor*v.x,base.getY(i)+factor*v.y,base.getZ(i)+factor*v.z));
      edgeCoords.needsUpdate=true;
      edges.geometry.computeBoundingSphere();
      loop.invalidate();
    }
    function reset(top:boolean) {
      controls.target.copy(center);
      camera.position.copy(center).addScaledVector(top ? new THREE.Vector3(0,-0.0001,1) : new THREE.Vector3(0.46,-1.25,0.86),span*3);
      camera.zoom=1;
      camera.updateProjectionMatrix();
      controls.update(); loop.invalidate();
    }
    function resize() {
      const w=area.clientWidth,h=area.clientHeight;
      if (!w || !h) return;
      const extent = span*Math.max(0.51,0.66*h/w);
      camera.left=-extent*w/h; camera.right=-camera.left;
      camera.top=extent; camera.bottom=-extent;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(2,devicePixelRatio));
      renderer.setSize(w,h);
      loop.invalidate();
    }
    // Recover the undeformed hit location by barycentric interpolation before probing.
    const ray = new THREE.Raycaster();
    let down: THREE.Vector2 | null = null;
    function start(e:PointerEvent) { down = new THREE.Vector2(e.clientX,e.clientY); }
    function pick(e:PointerEvent) {
      if (!down || down.distanceTo(new THREE.Vector2(e.clientX,e.clientY))>4) return;
      const box=canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(2*(e.clientX-box.left)/box.width-1,1-2*(e.clientY-box.top)/box.height),camera);
      const hit=ray.intersectObject(solid)[0];
      if (!hit?.face || !hit.barycoord) { dot.visible=false; setProbe(undefined); loop.invalidate(); return; }
      const p = new THREE.Vector3();
      [hit.face.a,hit.face.b,hit.face.c].forEach((id,i)=>p.addScaledVector(new THREE.Vector3().fromArray(mesh.positions,3*id),hit.barycoord!.getComponent(i)));
      mark(mesh[field]!.sample(p).nearest);
    }
    function mark(site:Site) {
      setProbe([site.value,...site.point.toArray()]);
      dot.position.copy(site.point);
      if (gain) dot.position.addScaledVector(mesh.displacement!.sample(site.point).offset,gain);
      dot.visible=true; loop.invalidate();
    }
    canvas.addEventListener('pointerdown',start);
    canvas.addEventListener('pointerup',pick);
    const observer=new ResizeObserver(resize);
    observer.observe(area); resize(); reset(false);
    view.current={ update,reset,peak:()=>mark(mesh[field]!.high) };
    return () => {
      view.current=null;
      observer.disconnect(); controls.dispose(); loop.dispose();
      canvas.removeEventListener('pointerdown',start); canvas.removeEventListener('pointerup',pick);
      geometry.dispose(); material.dispose(); edges.geometry.dispose(); lineMaterial.dispose();
      ghost.geometry.dispose(); ghost.material.dispose();
      dot.geometry.dispose(); dot.material.dispose(); renderer.dispose(); canvas.remove();
    };
  },[job,mesh,span]);
  useEffect(() => { view.current?.update(field,deform ? scale : 0); },[field,deform,scale]);
  return <div className="fea-view">
    <div ref={host} className="fea-canvas"/>
    <div className="fea-bar">
      {(['stress','displacement'] as const).map(key => <button key={key} disabled={!mesh[key]} aria-pressed={field===key} onClick={()=>setField(key)}>{title[key]}</button>)}
      <button disabled={!max} aria-pressed={deform} onClick={()=>setDeform(!deform)}>Deform {scale || 1}×</button>
      <button onClick={()=>view.current?.peak()}>Locate peak</button>
      <button onClick={()=>view.current?.reset(true)}>Top</button><button onClick={()=>view.current?.reset(false)}>Iso</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="fea-key">
      <strong>{title[field]} · {unit[field]}</strong>
      <div className="fea-ramp" style={{background:active.high.value === active.low.value ? ramp[4] : 'linear-gradient(to right,'+ramp.join(',')+')'}}/>
      <div className="fea-ticks">{[0,0.25,0.5,0.75,1].map(t=><span key={t}>{fmt(active.low.value+t*(active.high.value-active.low.value))}</span>)}</div>
      <small>{active.count.toLocaleString()} {field==='stress' ? 'stress sites' : 'nodes'} · Interpolated display · {deform ? 'Shape exaggerated '+scale+'×' : 'True shape'}</small>
    </div>
    <div className="fea-probe">{probe ? <>Nearest sample · <b>{fmt(probe[0])} {unit[field]}</b><br/>XYZ {probe.slice(1).map(fmt).join(', ')} mm</> : 'Drag to orbit · Scroll to zoom · Click to probe'}</div>
  </div>;
}
