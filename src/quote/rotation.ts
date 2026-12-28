import { Vector3 } from 'three';
import type { DisplayMeshDefinition } from '@aetheris/cad';

export interface Rotation {
  axis:number[];
  diameter:number;
  length:number;
  barrelDiameter:number;
  barrelLength:number;
  repeats:number;
  relief:number;
}

// Recover candidate axes from analytic cylinder normals and the kernel diameter.
// Opposite signs distinguish outside stock from a bore. A bore alone can
// locate a gear but must never turn a rectangular plate into a lathe part.
export function rotation(d:DisplayMeshDefinition):Rotation|undefined {
  const {positions:p,indices:ix,normals:n}=d;
  const position=(i:number)=>new Vector3().fromArray(p,3*ix[i]);
  const normal=(i:number)=>new Vector3().fromArray(n,3*ix[i]);
  const candidates=[];
  for(const r of d.ranges) {
    if(r.surfaceKind!=='Cylinder'||!r.diameterMm||!n?.length) continue;
    const start=r.startTriangle*3,end=start+r.triangleCount*3;
    const ref=normal(start);
    let min=1,best=1,j=start;
    for(let i=start+1;i<end;i++){
      const dot=ref.dot(normal(i));
      min=Math.min(min,dot);
      if(Math.abs(dot)<best){best=Math.abs(dot);j=i}
    }
    if(min>0.05||best>0.8) continue;
    const axis=ref.clone().cross(normal(j)).normalize();
    const radial=(v:Vector3)=>v.addScaledVector(axis,-axis.dot(v));
    const a=radial(position(start)),b=radial(position(j));
    const sign=b.sub(a).dot(normal(j).sub(ref))>0?1:-1;
    const center=a.addScaledVector(ref,-sign*r.diameterMm/2);
    let low=Infinity,high=-Infinity,err=0;
    for(let i=start;i<end;i++){
      const v=position(i),z=v.dot(axis);
      low=Math.min(low,z);high=Math.max(high,z);
      err=Math.max(err,Math.abs(radial(v).distanceTo(center)-r.diameterMm/2));
    }
    if(err>0.001||!(high>low)) continue;
    candidates.push({axis,center,outer:sign>0,width:high-low,diameter:r.diameterMm});
  }
  // Prefer the largest sustained cylindrical surface. Avoid a search over all
  // axes on perforated parts.
  candidates.sort((a,b)=>b.width*b.diameter-a.width*a.diameter);
  const main=candidates[0];
  if(!main)return;
  const {axis,center}=main;
  const x=axis.clone().cross(Math.abs(axis.z)<0.8?new Vector3(0,0,1):new Vector3(0,1,0)).normalize();
  const y=axis.clone().cross(x);
  let lo=Infinity,hi=-Infinity,radius=0;
  const v=new Vector3(),u=new Float64Array(p.length/3),w=new Float64Array(u.length);
  for(let i=0;i<u.length;i++){
    v.fromArray(p,3*i).sub(center);
    const z=v.dot(axis);
    lo=Math.min(lo,z);hi=Math.max(hi,z);
    u[i]=v.dot(x);w[i]=v.dot(y);
    radius=Math.max(radius,Math.hypot(u[i],w[i]));
  }
  const length=hi-lo;
  const barrel=candidates.find(c=>c.outer && Math.abs(axis.dot(c.axis))>0.99999 && center.distanceTo(c.center)<0.001);
  const turned=barrel && barrel.width>=length*0.32 && barrel.diameter>=radius*0.9;
  const pattern=d.ranges.length>=16 ? perimeter(ix,u,w,radius):undefined;
  if(!turned&&!pattern)return;
  return {axis:axis.toArray(),diameter:radius*2,length,barrelDiameter:barrel?.diameter??0,
    barrelLength:barrel?.width??0,repeats:pattern?.repeats??0,relief:pattern?.relief??0};
}

// Project triangle edges onto the spindle plane and sample the outside radius.
// Count evenly spaced rising flanks rather than CAD faces or tessellation vertices.
function perimeter(ix:Uint32Array,x:Float64Array,y:Float64Array,radius:number) {
  const count=1440,step=2*Math.PI/count,trace=new Float64Array(count);
  let budget=6000000;
  for(let i=0;i<ix.length;i++){
    const a=ix[i],b=ix[i%3===2?i-2:i+1];
    // Seams may have separate vertex indices on adjacent faces.
    const ax=x[a],ay=y[a],bx=x[b],by=y[b];
    const start=Math.atan2(ay,ax),cross=ax*by-ay*bx;
    const end=start+Math.atan2(cross,ax*bx+ay*by);
    const last=Math.floor(Math.max(start,end)/step);
    for(let k=Math.ceil(Math.min(start,end)/step);k<=last;k++){
      if(--budget<0)return;
      const det=Math.cos(k*step)*(by-ay)-Math.sin(k*step)*(bx-ax);
      if(Math.abs(det)<1e-12)continue;
      const r=cross/det,j=(k+count)%count;
      if(r>trace[j] && r<=radius+1e-6) trace[j]=r;
    }
  }
  const low=Math.min(...trace),relief=radius-low;
  if(low<radius*0.55 || relief<Math.max(0.05,radius*0.015))return;
  const threshold=low+relief*0.55,starts:number[]=[];
  for(let i=0;i<count;i++) if(trace[i]>=threshold && trace[(i+count-1)%count]<threshold)starts.push(i);
  const repeats=starts.length,period=count/repeats;
  if(repeats<8||repeats>120)return;
  if(starts.some((s,i)=>Math.abs((starts[i+1]??starts[0]+count)-s-period)>Math.max(2,period*0.05)))return;
  return {repeats,relief};
}
