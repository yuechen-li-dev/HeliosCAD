import { TelosDevice, TelosFrame } from '@aetheris/three-telos';
import { OrthographicCamera, WebGPUCoordinateSystem } from 'three';
import type { Assembly, Timeline } from './stockTimeline';
import sweepCode from './stockSweep.wgsl?raw';
import viewCode from './stockView.wgsl?raw';

export interface Camera { yaw:number; elevation:number; zoom:number }
export const iso: Camera = {yaw:.56,elevation:.68,zoom:1};
export const layers = ['Stock','Deviation','Contact','Finished CAD'] as const;
export type Layer = typeof layers[number];

function grid(width:number,height:number,step:number) {
  const cols=Math.ceil(width/step)+2, rows=Math.ceil(height/step)+2;
  const data=new Uint32Array((rows-1)*(cols*2+1));
  let k=0;
  for(let y=0;y<rows-1;y++) {
    for(let x=0;x<cols;x++) {
      data[k++]=y*cols+x;
      data[k++]=(y+1)*cols+x;
    }
    data[k++]=0xffffffff;
  }
  return data;
}

// Display the same cutter envelope used by the sweep. Only holder diameter
// and stickout are authored, so the upper holder is a short schematic sleeve.
function assembly(t:Assembly) {
  const data:number[]=[];
  function band(z0:number,z1:number,r0:number,r1:number,rgb:number[]) {
    function vertex(i:number,top:boolean) {
      const angle=i*Math.PI/24, r=top?r1:r0;
      data.push(Math.cos(angle)*r,Math.sin(angle)*r,top?z1:z0,...rgb);
    }
    for(let i=0;i<48;i++){
      vertex(i,false);vertex(i+1,false);vertex(i,true);
      vertex(i,true);vertex(i+1,false);vertex(i+1,true);
    }
  }
  const { diameter,fluteLength,pointAngle,tipDiameter }=t.cutter;
  const r=diameter/2, flat=pointAngle?(tipDiameter ?? 0)/2:r;
  const rise=pointAngle?(r-flat)/Math.tan(pointAngle*Math.PI/360):0;
  const gold=[1,.69,.23], dark=[.28,.39,.48], holder=t.holderDiameter/2;
  if(flat>0) band(0,0,0,flat,gold);
  if(rise>0) band(0,rise,flat,r,gold);
  band(rise,fluteLength,r,r,gold);
  band(fluteLength,t.stickout,r,r,[.71,.77,.81]);
  band(t.stickout,t.stickout,r,holder,dark);
  band(t.stickout,t.stickout+14,holder,holder,dark);
  band(t.stickout+14,t.stickout+14,holder,0,[.5,.61,.67]);
  return new Float32Array(data);
}

export function compareStock(data:Timeline, heights:Float32Array) {
  let max=0, different=0, removed=0;
  for(let i=0;i<data.cells;i++){
    const delta=Math.abs(heights[i]-data.fields[data.cells+i]);
    if (!Number.isFinite(delta)) throw new Error('Non-finite GPU stock sample.');
    if(delta>.001) different++;
    max=Math.max(max,delta);
    removed+=data.blank.top-heights[i];
  }
  return {max,different,volumeDelta:removed*data.pitch**2-data.removed};
}

export function stockRenderer(owner:TelosDevice,data:Timeline) {
  const {device,resources,canvas}=owner;
  const {width,height,cells,records,index,fields,pitch,blank}=data;
  const bytes=cells*4;
  const frame=new TelosFrame(owner);
  const sweep=resources.module('stock sweep',sweepCode);
  const view=resources.module('stock view',viewCode);
  const compute=device.createComputePipeline({layout:'auto',compute:{module:sweep,entryPoint:'sweep'}});
  const storage=GPUBufferUsage.STORAGE, copy=GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST;
  function allocate(size:number,usage:number) {
    const buffer=device.createBuffer({size,usage});
    resources.buffers.add(buffer);
    return buffer;
  }
  const prefix=allocate(bytes,storage|copy);
  const visible=allocate(bytes*2,storage|GPUBufferUsage.COPY_SRC);
  const reference=resources.buffer(fields,storage);
  const range=allocate(32,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
  const camera=allocate(112,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
  function bind(pipeline:GPUComputePipeline|GPURenderPipeline,buffers:GPUBuffer[]) {
    return device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
      entries:buffers.map((buffer,binding)=>({binding,resource:{buffer}}))});
  }
  const cuts=bind(compute,[range,resources.buffer(records,storage),resources.buffer(index,storage),prefix,visible]);
  const shared:Omit<GPURenderPipelineDescriptor,'vertex'>={
    layout:'auto',fragment:{module:view,entryPoint:'shade',targets:[{format:owner.format}]},
    depthStencil:{format:'depth32float',depthWriteEnabled:true,depthCompare:'less'},
    multisample:{count:owner.sampleCount},
  };
  const surface=device.createRenderPipeline({...shared,vertex:{module:view,entryPoint:'surface'},
    primitive:{topology:'triangle-strip',stripIndexFormat:'uint32'}});
  const detail=device.createRenderPipeline({...shared,vertex:{module:view,entryPoint:'lens'},
    fragment:{...shared.fragment!,entryPoint:'inspect'},primitive:{topology:'triangle-strip'}});
  const lens=bind(detail,[camera,visible]);
  const tool=device.createRenderPipeline({...shared,vertex:{module:view,entryPoint:'tool',
    buffers:[{arrayStride:24,attributes:[{shaderLocation:0,offset:0,format:'float32x3'},
      {shaderLocation:1,offset:12,format:'float32x3'}]}]}});
  const mesh=bind(surface,[camera,visible,reference]), cutter=bind(tool,[camera,visible,reference]);
  const tools=new Map(data.passes.map(p=>[p.tool.name,p.tool]));
  const parts=new Map(Array.from(tools,([name,t])=>{
    const a=assembly(t);
    return [name,{buffer:resources.buffer(a,GPUBufferUsage.VERTEX),count:a.length/6}];
  }));
  const grids=[1,2].map(step=>{
    const a=grid(width,height,step);
    return {buffer:resources.buffer(a,GPUBufferUsage.INDEX),count:a.length};
  });
  const rangeBytes=new ArrayBuffer(32);
  function dispatch(cmd:GPUCommandEncoder,first:number,last:number,t:number) {
    new Uint32Array(rangeBytes).set([width,height,first,last]);
    new Float32Array(rangeBytes,16).set([pitch,blank.bottom,blank.top,t]);
    device.queue.writeBuffer(range,0,rangeBytes);
    const pass=cmd.beginComputePass();
    pass.setPipeline(compute);
    pass.setBindGroup(0,cuts);
    pass.dispatchWorkgroups(data.columns,data.rows);
    pass.end();
  }
  // Up to 64 MiB of pass boundaries. Each copy contains the completed
  // prefix only. A seek inside a ramp never commits a partial cut.
  const checkpoints:{first:number;buffer:GPUBuffer}[]=[];
  let first=0;
  async function prepare() {
    const interval=Math.ceil(data.passes.length/Math.max(1,Math.floor(64*1024**2/bytes)));
    for(let i=interval;i<data.passes.length;i+=interval){
      const last=data.passes[i].first;
      const buffer=allocate(bytes,copy);
      const cmd=device.createCommandEncoder();
      dispatch(cmd,first,last,0);
      cmd.copyBufferToBuffer(prefix,0,buffer,0,bytes);
      device.queue.submit([cmd.finish()]);
      checkpoints.push({first:last,buffer});
      first=last;
    }
    const cmd=device.createCommandEncoder();
    dispatch(cmd,first,data.moves.length,0);
    const read=allocate(bytes,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
    cmd.copyBufferToBuffer(prefix,0,read,0,bytes);
    device.queue.submit([cmd.finish()]);
    first=data.moves.length;
    await read.mapAsync(GPUMapMode.READ);
    const comparison=compareStock(data,new Float32Array(read.getMappedRange()));
    read.unmap();
    resources.release(read);
    return {...comparison,checkpoints:checkpoints.length};
  }
  const cam=new OrthographicCamera();
  cam.coordinateSystem=WebGPUCoordinateSystem;
  cam.up.set(0,0,1);
  const uniforms=new ArrayBuffer(112);
  let lastDistance=-1;
  function draw(distance:number,orbit:Camera,layer:Layer,showTool:boolean,moving:boolean) {
    if(owner.stopped || !canvas.clientWidth || !canvas.clientHeight) return;
    const cursor=data.seek(distance);
    const {yaw,elevation,zoom}=orbit;
    const aspect=canvas.clientWidth/canvas.clientHeight;
    const scale=Math.hypot(blank.width,blank.depth);
    const size=.5*scale/zoom*Math.max(.88,1.12/aspect);
    const center=(blank.top+blank.bottom)*.5;
    cam.position.set(Math.sin(yaw)*scale*Math.cos(elevation),-Math.cos(yaw)*scale*Math.cos(elevation),
      center+scale*Math.sin(elevation));
    cam.lookAt(0,0,center);
    cam.left=-size*aspect;cam.right=size*aspect;cam.top=size;cam.bottom=-size;
    cam.near=.01;cam.far=scale*4;
    cam.updateProjectionMatrix();cam.updateMatrixWorld();
    const step=moving?2:1;
    const values=new Float32Array(uniforms);
    cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).toArray(values);
    new Uint32Array(uniforms,64).set([width,height,step,layers.indexOf(layer)]);
    values.set([pitch,blank.bottom,blank.top,0,...cursor.position,cursor.tool.cutter.diameter/2],20);
    device.queue.writeBuffer(camera,0,uniforms);
    frame.resize(canvas.clientWidth,canvas.clientHeight,Math.min(devicePixelRatio,1.75));
    frame.begin([.046,.082,.104,1]);
    if(lastDistance!==distance){
      let previous=checkpoints.length-1;
      while(previous>=0 && checkpoints[previous].first>cursor.i) previous--;
      const checkpoint=checkpoints[previous];
      if(first>cursor.i || first<(checkpoint?.first ?? 0)){
        first=checkpoint?.first ?? 0;
        if(checkpoint) frame.encoder.copyBufferToBuffer(checkpoint.buffer,0,prefix,0,bytes);
      }
      dispatch(frame.encoder,first,cursor.i,cursor.t);
      first=cursor.i;
      lastDistance=distance;
    }
    const pass=frame.pass('Digital stock');
    const g=grids[step-1];
    pass.setPipeline(surface);
    pass.setBindGroup(0,mesh);
    pass.setIndexBuffer(g.buffer,'uint32');
    pass.drawIndexed(g.count);
    if(showTool && layer!=='Finished CAD' && distance<data.length) {
      const part=parts.get(cursor.tool.name)!;
      pass.setPipeline(tool);pass.setBindGroup(0,cutter);
      pass.setVertexBuffer(0,part.buffer);pass.draw(part.count);
    }
    if(layer==='Contact' && distance<data.length){
      const side=Math.floor(Math.min(188*frame.dpr,frame.width*.29,frame.height*.4));
      pass.setViewport(frame.width-side-12,12,side,side,0,1);
      pass.setPipeline(detail);pass.setBindGroup(0,lens);pass.draw(4);
    }
    pass.end();
    frame.end();
  }
  return {prepare,draw};
}
