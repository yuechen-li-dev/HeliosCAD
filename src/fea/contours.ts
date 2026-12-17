import * as THREE from 'three';
import type { FeaResult } from '@aetheris/cad';

export type Field = 'stress' | 'displacement';
export const ramp = ['#232ab4','#006af5','#00bbfb','#00e1b2','#51db47','#e0ef29','#ffaf08','#fa5108','#c40926'];
const stops = ramp.map(c => new THREE.Color(c));

export function colorAt(t: number) {
  const s = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(s));
  return stops[i].clone().lerp(stops[i+1], s-i);
}

export type Site = { point: THREE.Vector3; value: number; offset: THREE.Vector3 };
type Branch = { site: Site; axis: number; left?: Branch; right?: Branch };

// A complete, uncut solid has a tensor-product grid. Use its trilinear basis
// for motion. For stress, clamp the interpolation at the outer cell centers.
function regularGrid(job: FeaResult, field: Field, sites: Site[]) {
  if (job.mode !== 'ProductionSolid' || job.openings.length) return;
  const shift = field === 'stress' ? 0.5 : 0;
  const counts = job.grid.map(n => n + (shift ? 0 : 1));
  if (counts.reduce((a,b)=>a*b) !== sites.length) return;
  const at = (p:THREE.Vector3,i:number) => p.getComponent(i)*job.grid[i]/job.size[i]-shift;
  const index = (x:number,y:number,z:number) => (z*counts[1]+y)*counts[0]+x;
  const ordered: Site[] = [];
  for (const site of sites) {
    const [x,y,z] = counts.map((_,i)=>at(site.point,i));
    if ([x,y,z].some((v,i)=>Math.abs(v-Math.round(v))>1e-6 || Math.round(v)<0 || Math.round(v)>=counts[i])) return;
    const id = index(Math.round(x),Math.round(y),Math.round(z));
    if (ordered[id]) return;
    ordered[id]=site;
  }
  return (point:THREE.Vector3) => {
    const t = counts.map((n,i)=>Math.min(n-1,Math.max(0,at(point,i))));
    const [x,y,z]=t.map(Math.round);
    const nearest=ordered[index(x,y,z)];
    const offset=new THREE.Vector3();
    let value=0;
    for (let mask=0;mask<8;mask++) {
      let weight=1;
      const [i,j,k]=t.map((v,axis)=>{
        const lo=Math.floor(v), f=v-lo, upper=mask & (1<<axis);
        weight*=upper ? f : 1-f;
        return upper ? lo+1 : lo;
      });
      if (weight===0) continue;
      const site=ordered[index(i,j,k)];
      value+=weight*site.value;
      offset.addScaledVector(site.offset,weight);
    }
    return { nearest, value:field==='stress' ? value : offset.length(), offset };
  };
}

// Keep the original solver sites for probing, even on the graded plate grid.
function tree(sites: Site[], depth = 0): Branch | undefined {
  if (!sites.length) return;
  const axis = depth % 3;
  sites.sort((a,b) => a.point.getComponent(axis) - b.point.getComponent(axis));
  const i = sites.length >> 1;
  return { site: sites[i], axis, left: tree(sites.slice(0,i),depth+1), right: tree(sites.slice(i+1),depth+1) };
}

export function fieldSites(job: FeaResult, field: Field) {
  const sites = field === 'stress'
    ? job.stress.map(([x,y,z,value]) => ({ point:new THREE.Vector3(x,y,z), value, offset:new THREE.Vector3() }))
    : job.displacement.map(([x,y,z,u,v,w]) => {
      const offset = new THREE.Vector3(u,v,w);
      return { point:new THREE.Vector3(x,y,z), value:offset.length(), offset };
    });
  if (!sites.length) return null;
  const regular = regularGrid(job,field,sites);
  const root = regular ? undefined : tree(sites);
  const neighbors = 16;
  const low = sites.reduce((s,p) => s.value < p.value ? s : p);
  const high = sites.reduce((s,p) => s.value > p.value ? s : p);
  function sample(point: THREE.Vector3) {
    // The plate kinematics are measured at the midplane and carried through the thickness.
    if (job.mode === 'LayeredPlate' && field === 'displacement') point = point.clone().setZ(job.size[2]/2);
    const best: { d:number; site:Site }[] = [];
    function visit(branch?: Branch) {
      if (!branch) return;
      const { site,axis,left,right } = branch;
      const d = point.distanceToSquared(site.point);
      let index = best.length;
      while (index && best[index-1].d > d) index--;
      if (index < neighbors) {
        best.splice(index,0,{ d,site });
        if (best.length > neighbors) best.pop();
      }
      const delta = point.getComponent(axis) - site.point.getComponent(axis);
      visit(delta < 0 ? left : right);
      if (best.length < neighbors || delta*delta <= best[neighbors-1].d) visit(delta < 0 ? right : left);
    }
    visit(root);
    const nearest = best[0].site;
    if (best[0].d < 1e-16) return { nearest, value: nearest.value, offset: nearest.offset };
    let total = 0, value = 0;
    const offset = new THREE.Vector3();
    // Taper the outermost neighbor to zero to avoid jumps where the set changes.
    const end = best.length === neighbors ? 1 / Math.sqrt(best[neighbors-1].d) : 0;
    for (const item of best) {
      const weight = (1/Math.sqrt(item.d) - end)**2;
      value += weight*item.site.value;
      total += weight;
      offset.addScaledVector(item.site.offset,weight);
    }
    if (!total) return { nearest, value:nearest.value, offset:nearest.offset };
    return { nearest, value:value/total, offset:offset.divideScalar(total) };
  }
  return { sample: regular ?? sample, low, high, count:sites.length };
}

// Reconstruct the admitted analysis domain in its local mm frame. Only a rectangular
// prism with through circles or swept slots is admitted by the browser solver.
export function contourMesh(job: FeaResult) {
  const [x,y,z] = job.size;
  const shape = new THREE.Shape();
  shape.moveTo(0,0); shape.lineTo(x,0); shape.lineTo(x,y); shape.lineTo(0,y); shape.closePath();
  for (const { center:[cx,cy], radius:r, spine:[u,v] } of job.openings) {
    const cut = new THREE.Path();
    const angle = Math.atan2(v,u);
    if (!u && !v) cut.absarc(cx,cy,r,0,Math.PI*2,true);
    else {
      cut.absarc(cx+u,cy+v,r,angle+Math.PI/2,angle-Math.PI/2,true);
      cut.absarc(cx-u,cy-v,r,angle-Math.PI/2,angle-3*Math.PI/2,true);
      cut.closePath();
    }
    shape.holes.push(cut);
  }
  const stock = new THREE.ExtrudeGeometry(shape,{ depth:z, bevelEnabled:false, curveSegments:32 });
  const original = stock.getAttribute('position');
  const limit = (Math.max(x,y,z)/48)**2;
  const positions: number[] = [], colors: number[] = [], offsets: number[] = [], indices: number[] = [];
  const ids = new Map<string,number>();
  const stress = fieldSites(job,'stress'), displacement = fieldSites(job,'displacement');
  const displacementColors: number[] = [];
  function vertex(p:THREE.Vector3) {
    const key = p.toArray().join(',');
    const existing = ids.get(key);
    if (existing != null) return existing;
    const id = ids.size;
    ids.set(key,id);
    positions.push(p.x,p.y,p.z);
    const motion = displacement?.sample(p);
    offsets.push(...(motion?.offset.toArray() ?? [0,0,0]));
    const add = (target: number[], sites:typeof stress, value:number) => {
      if (!sites) return;
      const range = sites.high.value - sites.low.value;
      target.push(...colorAt(range > 0 ? (value-sites.low.value)/range : 0.5).toArray());
    };
    add(colors,stress,stress?.sample(p).value ?? 0);
    add(displacementColors,displacement,motion?.value ?? 0);
    return id;
  }
  // Split the longest edge to a shared threshold, including both sides of each seam.
  function triangle(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3) {
    const ab = a.distanceToSquared(b), bc = b.distanceToSquared(c), ca = c.distanceToSquared(a);
    if (Math.max(ab,bc,ca) <= limit) {
      indices.push(vertex(a),vertex(b),vertex(c));
      return;
    }
    if (bc >= ab && bc >= ca) [a,b,c] = [b,c,a];
    else if (ca > ab) [a,b,c] = [c,a,b];
    const m = a.clone().lerp(b,0.5);
    triangle(a,m,c);
    triangle(m,b,c);
  }
  const point = (i:number) => new THREE.Vector3().fromBufferAttribute(original,i);
  for (let i=0; i<original.count; i+=3) triangle(point(i),point(i+1),point(i+2));
  stock.dispose();
  return { positions, indices, offsets, stress, displacement, colors: { stress:colors, displacement:displacementColors } };
}
