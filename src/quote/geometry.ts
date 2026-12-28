import type { Aetheris, DisplayMesh } from '@aetheris/cad';
import { rotation, type Rotation } from './rotation';
import { importedProject } from '../app/localProject';

export interface Shape {
  boundsMm:number[];
  volumeMm3:number;
  areaMm2:{flat:number; round:number; complex:number};
  faces:number;
  envelopeFlatMm2:number;
  envelopeFaces:number;
  surfaces:Record<string,number>;
  smallCylinderPatches:number;
  repaired:boolean;
  collapsedTriangles:number;
  rotation?:Rotation;
}

// Only the imported body can supply geometry. A refused CAM proposal, raw STEP
// entity counts and an earlier display model are never used as a proxy for it.
export async function recoverShape(worker:Aetheris,name:string,text:string,sha256:string) {
  const {root,documents}=importedProject(name,text,sha256);
  const {model,diagnostics}=await worker.compile(documents[root],{sourceName:root,projectDocuments:documents});
  try {
    const errors=diagnostics.filter(d=>d.severity==='error');
    if(!model || errors.length) {
      const reason=errors.find(d=>d.code.includes('import'))??errors[0];
      throw Error(reason?.message || 'No solid. Supply a single closed STEP part.');
    }
    return measureShape(model.mesh);
  } finally {await model?.dispose()}
}

export function measureShape(mesh:DisplayMesh):Shape {
  const q=mesh.importedAsset?.qualification;
  if(mesh.units!=='mm'||mesh.schema!=='aetheris/display-mesh/1'||mesh.definitions.length!==1||mesh.occurrences.length!==1)
    throw Error('Separate the assembly and quote each solid in millimetres.');
  const {positions:p,indices,ranges}=mesh.definitions[0];
  if(!q || q.geometryStatus!=='Qualified' || q.displayStatus!=='Complete' ||
    !ranges.length || q.boundFaces!==ranges.length || q.displayedFaces!==ranges.length)
    throw Error('Requires qualified geometry and complete face coverage. Import status '+(q?.geometryStatus??'unknown')+' / '+(q?.displayStatus??'unknown')+'. Check the STEP import report.');
  const count=indices.length/3;
  if(!count||!Number.isInteger(count)||count>500000||p.length%3) throw Error('No usable mesh or triangle budget exceeded.');
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  // The display buffers split vertices at normal/UV seams. Weld by position
  // before requiring each edge to have exactly two opposite uses.
  const ids=new Map<string,number>(), vertices=new Uint32Array(p.length/3);
  for(let i=0;i<p.length;i+=3) {
    for(let k=0;k<3;k++) {
      const v=p[i+k];
      if(!Number.isFinite(v)) throw Error('Invalid mesh coordinate.');
      lo[k]=Math.min(lo[k],v); hi[k]=Math.max(hi[k],v);
    }
    const key=[p[i],p[i+1],p[i+2]].map(x=>Math.round(x*1e6)).join(',');
    if(!ids.has(key)) ids.set(key,ids.size);
    vertices[i/3]=ids.get(key)!;
  }
  const boundsMm=hi.map((x,k)=>x-lo[k]);
  const edges=new Map<number,number>(), seen=new Uint8Array(count);
  const parent=Int32Array.from({length:count},(_,i)=>i);
  function root(i:number):number {
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i;
  }
  function edge(a:number,b:number,triangle:number) {
    if(a===b || a===undefined || b===undefined) throw Error('Collapsed or invalid mesh edge.');
    const key=Math.min(a,b)*ids.size+Math.max(a,b);
    const previous=edges.get(key);
    if(previous===undefined) edges.set(key,a<b?triangle+1:-triangle-1);
    else {
      if(!previous || (previous>0)===(a<b)) throw Error('Non-manifold or inconsistently wound mesh.');
      parent[root(triangle)]=root(Math.abs(previous)-1);
      edges.set(key,0);
    }
  }
  const areaMm2={flat:0,round:0,complex:0},surfaces:Record<string,number>={};
  let volumeMm3=0,smallCylinderPatches=0,collapsedTriangles=0,envelopeFlatMm2=0,envelopeFaces=0;
  const coincident=(a:number,b:number)=>Math.hypot(p[a]-p[b],p[a+1]-p[b+1],p[a+2]-p[b+2])<=1e-9;
  for(const r of ranges) {
    const kind=r.surfaceKind??'Unknown';
    surfaces[kind]=(surfaces[kind]??0)+1;
    const group=kind==='Plane'?'flat':['Cylinder','Cone'].includes(kind)?'round':'complex';
    if(kind==='Cylinder' && r.diameterMm && r.diameterMm<4) smallCylinderPatches++;
    if(!Number.isInteger(r.startTriangle)||!Number.isInteger(r.triangleCount)||r.triangleCount<1||
        r.startTriangle<0||r.startTriangle+r.triangleCount>count) throw Error('Incomplete face mesh.');
    let faceArea=0;
    // Test the entire planar patch against the six stock planes. A tilted
    // wall meeting a stock corner must not get credit for a pre-finished face.
    let planes=group==='flat'?63:0;
    for(let t=r.startTriangle;t<r.startTriangle+r.triangleCount;t++) {
      if(seen[t]++) throw Error('Overlapping mesh ranges.');
      const i=indices[3*t],j=indices[3*t+1],k=indices[3*t+2];
      const a=3*i,b=3*j,c=3*k;
      if(planes) for(const v of [a,b,c]) for(let axis=0;axis<3;axis++) {
        if(p[v+axis]-lo[axis]>1e-6) planes&=~(1<<axis);
        if(hi[axis]-p[v+axis]>1e-6) planes&=~(8<<axis);
      }
      // Poles and seams can repeat a vertex. Omit only a zero-length side,
      // then demand full face coverage and closure of the remaining triangles.
      if(coincident(a,b)||coincident(b,c)||coincident(c,a)) {
        seen[t]=2; collapsedTriangles++; continue;
      }
      edge(vertices[i],vertices[j],t);edge(vertices[j],vertices[k],t);edge(vertices[k],vertices[i],t);
      const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2];
      const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
      const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
      const area=Math.hypot(x,y,z)/2;
      if(!(area>0)) throw Error('Degenerate surface triangle.');
      areaMm2[group]+=area;
      faceArea+=area;
      volumeMm3+=((p[a]-lo[0])*x+(p[a+1]-lo[1])*y+(p[a+2]-lo[2])*z)/6;
    }
    if(!faceArea) throw Error('A STEP face has no area in the mesh.');
    if(planes){envelopeFlatMm2+=faceArea;envelopeFaces++;}
  }
  const first=seen.indexOf(1);
  if(seen.includes(0)||edges.size*2!==3*(count-collapsedTriangles)||parent.some((_,i)=>seen[i]===1 && root(i)!==root(first)))
    throw Error('Open or disconnected mesh. Split bodies or repair missing faces.');
  const envelope=boundsMm.reduce((a,b)=>a*b,1);
  if(!(volumeMm3>0 && volumeMm3<=envelope*1.000001 && Number.isFinite(envelope))) throw Error('Check solid orientation and bounding volume.');
  return {boundsMm,volumeMm3,areaMm2,faces:ranges.length,envelopeFlatMm2,envelopeFaces,
    surfaces,smallCylinderPatches,collapsedTriangles,repaired:!!q.repairs?.length,rotation:rotation(mesh.definitions[0])};
}
