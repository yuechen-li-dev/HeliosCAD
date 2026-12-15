import { describe,expect,it } from 'vitest';
import type { Result } from './bearingMount';
import { decodeSurface, timeline } from './stockTimeline';

function sample(count=9) {
  const bytes=new ArrayBuffer(12);
  const view=new DataView(bytes);
  view.setUint32(0,count,true);
  view.setFloat32(4,1.25,true);
  view.setFloat32(8,.75,true);
  return {width:3,height:3,runs:btoa(String.fromCharCode(...new Uint8Array(bytes)))};
}

describe('Posted stock preview',()=>{
  it('keeps the target and replay separate and rejects truncated and oversized runs',()=>{
    const grid=decodeSurface(sample());
    expect([...grid]).toEqual([...Array(9).fill(1.25),...Array(9).fill(.75)]);
    expect(()=>decodeSurface(sample(8))).toThrow(/Incomplete/);
    expect(()=>decodeSurface(sample(10))).toThrow(/Invalid/);
  });

  it('seeks signed arcs in the work frame, then rewinds across a pass boundary',()=>{
    const pose=(x:number,y:number,z:number)=>({xy:{x,y},z});
    const begin={mode:'State',tool:'mill',kind:'Begin',operation:'rim',stage:'Rough'};
    const cut={mode:'Feed',tool:'mill',kind:'Arc',length:Math.PI/2,sweep:-Math.PI/2,
      center:{x:1,y:1},from:pose(2,1,-1),to:pose(1,0,-1)};
    const next={...cut,kind:'Ramp',from:cut.to,to:pose(2,0,-2),sweep:0,center:null,length:Math.SQRT2};
    const job={canPost:true,verification:{verified:true,pitch:1},removal:{blank:{width:3,depth:3,top:4,bottom:0}},
      setups:[{axis:'+Z',origin:[-1,-1,4],tools:[{name:'mill',cutter:{diameter:1}}],
        program:{events:[begin,cut,{...begin,stage:'Floor'},next]}}]};
    const result={job,build:{surface:sample()}} as unknown as Result;
    const plan=timeline(result);
    expect(plan.seek(plan.length).position).toEqual([1,-1,2]);
    expect(plan.seek(Math.PI/2).pass).toBe(1);
    const mid=plan.seek(Math.PI/4);
    expect(mid.pass).toBe(0);
    expect(mid.position[0]).toBeCloseTo(Math.SQRT1_2);
    expect(mid.position[1]).toBeCloseTo(-Math.SQRT1_2);
    expect(plan.seek(0).position).toEqual([1,0,3]);
    result.job.canPost=false;
    expect(()=>timeline(result)).toThrow(/Verify/);
  });
});
