import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ContourResult, Motion } from './contourReview';

function point(m:Motion,t:number) {
  const a=m.from.xy,b=m.to.xy,c=m.center;
  const z=m.from.z+t*(m.to.z-m.from.z);
  if(!c)return new T.Vector3(a.x+t*(b.x-a.x),a.y+t*(b.y-a.y),z);
  const angle=Math.atan2(a.y-c.y,a.x-c.x)+m.sweep*t,r=Math.hypot(a.x-c.x,a.y-c.y);
  return new T.Vector3(c.x+r*Math.cos(angle),c.y+r*Math.sin(angle),z);
}

// The solids are stage snapshots. Only the motion is interpolated. All positions are
// in the active program's G54 frame, including the back-face registration.
function assemble(job:ContourResult,index:number) {
  const scene=new T.Scene(),setup=job.setups[index],f=job.mounted.fixture;
  const jaw=index===0,front=index===1;
  const back=job.turn.backOriginInJaws;
  const shift=jaw?new T.Vector3():new T.Vector3(-back.xy.x,-back.xy.y,-back.z);
  const stock=new T.Group(),target=new T.Group();
  scene.add(stock,target);
  function surface(key:string,color:number,parent:T.Object3D){
    const data=job.meshes[key],g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(data.normals,3));
    g.setIndex(new T.BufferAttribute(data.indices,1));
    const obj=new T.Mesh(g,new T.MeshStandardMaterial({color,roughness:.6,metalness:.15,side:T.DoubleSide}));
    parent.add(obj);
    return obj;
  }
  if(!front)for(const item of f.items){
    const {phase,name,placement:p}=item;
    if(phase==='free'||(phase==='locate'&&jaw)||(phase==='cut'&&!jaw)||(phase==='blank'&&!jaw))continue;
    const parent=phase==='blank'?stock:phase==='finished'&&jaw?target:scene;
    const color=phase==='finished'?0x6297b8:phase==='blank'?0x93adbd:phase==='cut'?0xe29342:
      name.includes('Screw')?0x425363:phase==='locate'?0xf1a249:0x435a6c;
    const obj=surface('mounted/'+name,color,parent);
    obj.rotation.z=p.rotationDegrees*Math.PI/180;
    obj.position.set(p.x,p.y,p.z).add(shift);
  }
  const b=job.turn.envelope;
  if(front){
    if(job.settings.stock==='preform')surface('turn/Incoming',0x98afba,stock).position.z=-setup.origin[2];
    else {
      const height=b.top-b.bottom;
      const box=new T.Mesh(new T.BoxGeometry(b.width,b.depth,height),new T.MeshStandardMaterial({color:0x98afba}));
      box.position.z=-height/2;stock.add(box);
    }
    surface('turn/AfterFront',0x45b9a7,target).position.z=-setup.origin[2];
  }else if(!jaw){
    const work=surface('turn/AfterFront',0x45b9a7,scene);
    work.rotation.x=Math.PI;
    work.position.z=-setup.origin[2];
  }
  const motions=setup.program.events.filter(m=>m.mode!=='State'&&m.length>0);
  const tools=new Map<string,T.Group>();
  for(const t of setup.tools){
    const tool=new T.Group();
    function cylinder(d:number,h:number,z:number,color:number){
      if(h<=0)return;
      const obj=new T.Mesh(new T.CylinderGeometry(d/2,d/2,h,32),new T.MeshStandardMaterial({color}));
      obj.rotation.x=Math.PI/2;
      obj.position.z=z+h/2;tool.add(obj);
    }
    cylinder(t.cutter.diameter,t.cutter.fluteLength,0,0xf6b640);
    cylinder(t.cutter.diameter,t.stickout-t.cutter.fluteLength,t.cutter.fluteLength,0xc0ccd3);
    cylinder(t.holderDiameter,18,t.stickout,0x69788a);
    tools.set(t.name,tool);scene.add(tool);
  }
  const paths=new T.Group();scene.add(paths);
  for(const mode of ['Feed','Rapid']){
    const points:T.Vector3[]=[];
    for(const m of motions.filter(m=>m.mode===mode)){
      const n=m.center?Math.max(3,Math.ceil(Math.abs(m.sweep)*16)):1;
      for(let i=0;i<n;i++)points.push(point(m,i/n),point(m,(i+1)/n));
    }
    const path=new T.LineSegments(new T.BufferGeometry().setFromPoints(points),
      new T.LineBasicMaterial({color:mode==='Feed'?0xffc552:0x7ae1fa,depthTest:false,transparent:true,opacity:mode==='Feed'?.8:.32}));
    path.renderOrder=2;paths.add(path);
  }
  const light=new T.DirectionalLight(0xfff6dd,2.6);
  light.position.set(30,-80,120);scene.add(light,new T.HemisphereLight(0xe7f5ff,0xc5ced3,1.8));
  function position(at:number,show:boolean){
    const n=at*motions.length,i=Math.min(Math.floor(n),motions.length-1),m=motions[i];
    stock.visible=at===0;target.visible=!stock.visible;
    paths.visible=show;
    for(const [name,obj] of tools){
      obj.visible=name===m?.tool&&at>0&&at<1;
      if(obj.visible)obj.position.copy(point(m,n-i));
    }
    return m;
  }
  return {scene,position};
}

export function ContourScene({job,index}:{job:ContourResult;index:number}) {
  const host=useRef<HTMLDivElement>(null);
  const [problem,setProblem]=useState('');
  const [progress,seek]=useState(1);
  const [running,play]=useState(false);
  const [show,paths]=useState(false);
  const view=useRef<((n:number,visible:boolean)=>void)|null>(null);
  const [caption,label]=useState('');
  useEffect(()=>{
    if(job.displayError)return;
    const root=host.current!;
    let renderer:T.WebGLRenderer;
    try{renderer=new T.WebGLRenderer({antialias:true})}
    catch{setProblem('WebGL unavailable. Review the grip section and setup sheets.');return}
    const {scene,position}=assemble(job,index);
    const camera=new T.PerspectiveCamera(33,1,.1,1500);
    camera.up.set(0,0,1);
    renderer.setClearColor(0x17232c);
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    root.appendChild(renderer.domElement);
    const orbit=new OrbitControls(camera,renderer.domElement);
    const render=()=>renderer.render(scene,camera);
    orbit.addEventListener('change',render);
    const size=new ResizeObserver(()=>{
      const {clientWidth:w,clientHeight:h}=root;
      if(!w||!h)return;
      camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);
      const zoom=(index===1?Math.max(job.turn.envelope.width,job.turn.envelope.depth)/94:1.19)*Math.max(1,1.3/camera.aspect);
      camera.position.set(88*zoom,-138*zoom,129*zoom);
      orbit.target.set(0,0,index===1?-5:-9);orbit.update();render();
    });
    size.observe(root);
    view.current=(n,visible)=>{
      const m=position(n,visible);
      label(n===0?'Incoming stock':n===1?(index===2?'Seated OP10 stock':'Target geometry'):m?m.tool+' · '+m.mode+' · '+m.stage:'');
      render();
    };
    return ()=>{
      view.current=null;size.disconnect();orbit.dispose();
      scene.traverse(o=>{if(o instanceof T.Mesh||o instanceof T.LineSegments){o.geometry.dispose();o.material.dispose()}});
      renderer.dispose();renderer.domElement.remove();
    };
  },[job,index]);
  useEffect(()=>{view.current?.(progress,show)},[progress,show]);
  useEffect(()=>{
    if(!running)return;
    const id=setInterval(()=>seek(p=>Math.min(1,p+.003)),40);
    return ()=>clearInterval(id);
  },[running]);
  useEffect(()=>{if(progress===1&&running)play(false)},[progress,running]);
  return <div className="contour-scene">
    <div ref={host} className="contour-canvas">{(job.displayError||problem)&&<p role="alert">{job.displayError||problem}</p>}</div>
    <div className="contour-transport">
      <button disabled={!!job.displayError||!!problem} onClick={()=>{if(progress===1)seek(0);play(!running)}}>{running?'Pause':'Play path'}</button>
      <input aria-label="Motion progress" type="range" min="0" max="1" step=".001" value={progress}
        onChange={e=>{play(false);seek(+e.target.value)}}/>
      <label><input type="checkbox" checked={show} onChange={e=>paths(e.target.checked)}/>Paths</label>
      <span>{caption}</span>
    </div>
    <p>Drag to orbit · Scroll to zoom · Tool envelope and recorded motion over stage solids. Playback time is illustrative.</p>
  </div>;
}
