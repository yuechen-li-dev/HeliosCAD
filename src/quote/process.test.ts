import {expect,it} from 'vitest';
import type {DisplayMeshDefinition} from '@aetheris/cad';
import {rotation} from './rotation';
import {product,recognize} from './process';
import {estimate,price,reply,sampleRates,emptyLine} from './estimate';
import {request,table} from './intake';
import type {Shape} from './geometry';

// Cylinder along Y, displaced from the origin. A second ring optionally
// represents the outside profile around a central bore.
function body(bore=false,teeth=0) {
  const positions:number[]=[],normals:number[]=[],indices:number[]=[];
  const add=(radius:number,sign:number,pattern:number)=>{
    const offset=positions.length/3;
    for(let i=0;i<96;i++){
      const a=i*Math.PI/48,r=radius+(pattern?Math.cos(pattern*a):0);
      for(const y of [11,18]){
        positions.push(6+r*Math.cos(a),y,-4+r*Math.sin(a));
        normals.push(sign*Math.cos(a),0,sign*Math.sin(a));
      }
      const j=offset+i*2,k=offset+((i+1)%96)*2;
      indices.push(j,j+1,k,k,j+1,k+1);
    }
  };
  add(3,bore?-1:1,0);
  if(teeth)add(10,1,teeth);
  const ranges=[{startTriangle:0,triangleCount:192,surfaceKind:'Cylinder',diameterMm:6},
    ...Array.from({length:teeth*2},()=>({surfaceKind:'Plane'}))];
  return {positions,normals,indices,ranges} as unknown as DisplayMeshDefinition;
}
const shape:Shape={boundsMm:[6,7,6],areaMm2:{flat:55,round:130,complex:0},volumeMm3:190,
  faces:3,envelopeFaces:2,envelopeFlatMm2:55,surfaces:{Cylinder:1,Plane:2},repaired:false,
  smallCylinderPatches:0,collapsedTriangles:0,rotation:rotation(body())};

it('finds an offset spindle but a bore by itself is not turned stock',()=>{
  expect(shape.rotation?.length).toBeCloseTo(7);
  expect(shape.rotation?.diameter).toBeCloseTo(6);
  expect(recognize(undefined,shape).turning).toBe(true);
  expect(rotation(body(true))).toBeUndefined();
});
it('distinguishes regular lobes from a corroborated gear and a pawl for a gear',()=>{
  const gear={...shape,rotation:rotation(body(true,12))};
  expect(gear.rotation?.repeats).toBe(12);
  expect(recognize(undefined,gear)).toMatchObject({gearCandidate:true,gear:false});
  expect(recognize({description:'Bevel Pinion'},gear)).toMatchObject({gear:true,bevel:true});
  expect(recognize({description:'Pawl for Metal Ratcheting Gear'},shape)).toMatchObject({gearCandidate:false});
  expect(recognize({description:'Gear housing'},shape).gear).toBe(false);
});
it('takes identity from the product and flags a thread omitted on a fastener',()=>{
  const p=product('renamed.step',"FILE_NAME('X','',('McMaster Carr Supply'),('Supply'),'','',''); #17=PRODUCT('7','123A99_NO THREADS_Hex Head Screw','',(#2));");
  expect(p.code).toBe('123A99');
  const item={input:{...emptyLine,part:'renamed'},source:'X',evidence:{file:'x',sha256:'x',product:p,shape}};
  const line=price(item,sampleRates);
  expect(line.basis).toBe('Turn + thread');
  expect(line.process).toMatchObject({thread:true,omitted:true,purchaseCandidate:true});
  expect(line.range?.drivers.some(d=>d.name==='threading')).toBe(true);
  expect(line.range?.stockMm).toHaveLength(2);
  expect(price({...item,input:{...item.input,route:'mill'}},sampleRates).range?.stockMm).toHaveLength(3);
  expect(recognize({description:'NO THREADS_Metal Gear'}).thread).toBe(false);
  expect(recognize({description:'Unthreaded stud'}).thread).toBe(false);
});
it('requires explicit purchasing data, rounds packs up and excludes machining and private costs',()=>{
  const items=table('Part,Qty,Route,PackSize,PackUsd,SupplierRef\nWidget,11,buy,10,12,PRIVATE-123');
  const report=estimate({items,rates:sampleRates,reference:'Test'});
  const line=report.lines[0];
  expect(line.amount?.packs).toBe(2);
  expect(line.amount?.costUsd).toEqual({purchase:24,procurement:17.5,extra:0});
  expect(line.amount?.lotCents).toBe(5192);
  expect(reply(report)).not.toContain('PRIVATE');
  expect(estimate(request(JSON.stringify(report),'saved'))).toEqual(report);
  for(const patch of [{supplierRef:''},{packSize:'1.5'},{packUsd:'0'},{route:'byu'}])
    expect(price({...items[0],input:{...items[0].input,...patch}},sampleRates).amount).toBeNull();
});
