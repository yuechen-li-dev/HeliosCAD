import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { FeaResult } from '@aetheris/cad';
import { contourMesh, fieldSites } from './contours';

function fixture(): FeaResult {
  const displacement:FeaResult['displacement']=[];
  for (const x of [0,10,20]) for (const y of [0,10]) for (const z of [0,2])
    displacement.push([x,y,z,0,0,-x*0.03]);
  return {
    analysis:'Pull', body:'Block', mode:'ProductionSolid', material:'Test',
    size:[20,10,2], grid:[2,1,1], openings:[], supports:[], loads:[], applied:[], reaction:[],
    residualN:0, iterations:1, messages:[], maximumDisplacement:0.6, study:null, peak:null, displacement:displacement.reverse(),
    stress:[[15,5,1,10],[5,5,1,30]]
  };
}

it('reproduces linear deflection, clamps cell values and keeps the nearest probe raw',()=>{
  const job=fixture();
  const motion=fieldSites(job,'displacement')!;
  const sample=motion.sample(new Vector3(7.5,8,1.4));
  expect(sample.offset.z).toBeCloseTo(-0.225);
  expect(sample.nearest.value).toBeCloseTo(0.3);
  const stress=fieldSites(job,'stress')!;
  expect(stress.sample(new Vector3(0,0,0)).value).toBe(30);
  expect(stress.sample(new Vector3(10,5,1)).value).toBe(20);
  expect(stress.sample(new Vector3(20,10,2)).value).toBe(10);
});

it('leaves round and slotted openings empty and never invents an unrequested field',()=>{
  const job=fixture();
  job.displacement=[];
  job.openings=[{center:[4,5,1],radius:2,spine:[0,0]},{center:[14,5,1],radius:1,spine:[2,0]}];
  const mesh=contourMesh(job);
  expect(mesh.displacement).toBeNull();
  expect(mesh.colors.stress).toHaveLength(mesh.positions.length);
  let area=0;
  for(let i=0;i<mesh.indices.length;i+=3) {
    const [a,b,c]=mesh.indices.slice(i,i+3).map(id=>new Vector3().fromArray(mesh.positions,3*id));
    if (a.z===2 && b.z===2 && c.z===2) area+=b.sub(a).cross(c.sub(a)).length()/2;
  }
  expect(area).toBeCloseTo(200-5*Math.PI-8,1);
});
