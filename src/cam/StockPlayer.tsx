import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { TelosDevice } from '@aetheris/three-telos';
import { iso, layers, stockRenderer, type Camera, type Layer } from './stockGpu';
import { timeline, type Timeline } from './stockTimeline';
import type { Result } from './bearingMount';
import './stock.css';

const legend: Record<Layer,string> = {
  Stock:'Gold cutter  ·  Silver shank  ·  Schematic holder',
  Deviation:'Compared with the STEP surface · 0.001 mm display threshold',
  Contact:'Gold · cutter footprint   /   Green · new cut in the last millimetre   /   Detail · top view',
  'Finished CAD':'Target surface sampled from the finished STEP solid',
};

function CpuView({data,layer}:{data:Timeline;layer:Layer}) {
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const ctx=ref.current!.getContext('2d')!;
    const {width,height,fields,cells,blank}=data;
    const image=ctx.createImageData(width,height);
    for(let i=0;i<cells;i++){
      const z=fields[(layer==='Finished CAD'?0:cells)+i];
      if(z<=blank.bottom) continue;
      const l=(z-blank.bottom)/(blank.top-blank.bottom);
      const k=(height-1-Math.floor(i/width))*width+i%width;
      image.data.set([50+155*l,90+145*l,105+140*l,255],k*4);
    }
    ctx.putImageData(image,0,0);
  },[data,layer]);
  return <canvas className="stock-cpu" aria-label="CPU final stock, top view" ref={ref} width={data.width} height={data.height}/>;
}

type Engine=ReturnType<typeof stockRenderer>;
export type StockView = {position:number; rate:number; orbit:Camera; tool:boolean; layer:Layer};
type Bookmark = {bookmark:RefObject<StockView | null>};

function Player({data,bookmark}:{data:Timeline} & Bookmark) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const [engine,setEngine]=useState<Engine>();
  const [report,setReport]=useState<Awaited<ReturnType<Engine['prepare']>>>();
  const [fault,setFault]=useState('');
  const [playing,play]=useState(false);
  // Persist only the view. GPU resources and playback stop on leaving this panel.
  const [initial]=useState(()=>bookmark.current);
  const [position,seek]=useState(initial?.position ?? 0);
  const [rate,setRate]=useState(initial?.rate ?? 1);
  const [orbit,look]=useState(initial?.orbit ?? iso);
  const [tool,setTool]=useState(initial?.tool ?? true);
  const [layer,setLayer]=useState<Layer>(initial?.layer ?? 'Stock');
  useLayoutEffect(()=>{
    bookmark.current={position,rate,orbit,tool,layer};
  },[bookmark,position,rate,orbit,tool,layer]);
  const [resize,refresh]=useState(0);
  const drag=useRef<{x:number;y:number}|null>(null);
  const cursor=data.seek(position);
  const done=position>=data.length;
  useEffect(()=>{
    let gpu:TelosDevice|undefined;
    const abort=new AbortController();
    const watch=new ResizeObserver(()=>refresh(n=>n+1));
    watch.observe(canvas.current!);
    function fail(message:string){
      if(abort.signal.aborted) return;
      setFault(message);
      play(false);
      setEngine(undefined);
      setLayer('Stock');
      gpu?.dispose();
    }
    async function start(){
      gpu=await TelosDevice.create(canvas.current!,fail,abort.signal);
      if(abort.signal.aborted){gpu.dispose();return;}
      const renderer=stockRenderer(gpu,data);
      const summary=await renderer.prepare();
      if(!abort.signal.aborted && !gpu.stopped){setReport(summary);setEngine(renderer);}
    }
    void start().catch(e=>fail(String(e)));
    return ()=>{abort.abort();watch.disconnect();gpu?.dispose();};
  },[data]);
  useEffect(()=>{
    engine?.draw(position,orbit,layer,tool,playing);
  },[engine,position,orbit,layer,tool,playing,resize]);
  useEffect(()=>{
    if(!playing || done) return;
    let last=performance.now(), id=0;
    function tick(now:number){
      const distance=Math.min(now-last,100)*data.length*rate/60000;
      last=now;
      seek(value=>Math.min(data.length,value+distance));
      id=requestAnimationFrame(tick);
    }
    id=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(id);
  },[playing,done,rate,data]);
  const running=playing && !done;
  function jump(to:number){
    play(false);
    seek(Math.min(data.length,Math.max(0,to)));
    if(layer==='Finished CAD')setLayer('Stock');
  }
  const pass=cursor.pass;
  return <section className="stock-player" aria-label="Digital stock">
    <div className="stock-toolbar">
      {layers.filter(l=>!fault || l==='Stock' || l==='Finished CAD').map(l=>
        <button key={l} aria-pressed={l===layer} onClick={()=>{
          setLayer(l);
          if(l==='Finished CAD')play(false);
          if(l==='Contact')setTool(false);
          else if(layer==='Contact')setTool(true);
        }}>{l==='Stock'?'As cut':l}</button>)}
      {!fault && <div>
        <button disabled={layer==='Finished CAD'} aria-pressed={tool} onClick={()=>setTool(!tool)}>Tool</button>
        <button onClick={()=>look(iso)}>Iso</button>
        <button onClick={()=>look({...iso,yaw:0,elevation:Math.PI/2-.0001})}>Top</button>
      </div>}
    </div>
    <div className="stock-stage">
      {fault ? <CpuView data={data} layer={layer}/> :
        <canvas aria-label="3D stock preview" ref={canvas}
          onPointerDown={e=>{drag.current={x:e.clientX,y:e.clientY};e.currentTarget.setPointerCapture(e.pointerId);}}
          onPointerMove={e=>{
            if(!drag.current)return;
            const dx=e.clientX-drag.current.x,dy=e.clientY-drag.current.y;
            drag.current={x:e.clientX,y:e.clientY};
            look(o=>({...o,yaw:o.yaw-dx*.009,elevation:Math.min(1.5707,Math.max(.08,o.elevation+dy*.009))}));
          }} onLostPointerCapture={()=>{drag.current=null;}}
          onWheel={e=>look(o=>({...o,zoom:Math.min(4,Math.max(.55,o.zoom*Math.exp(-e.deltaY*.001)))}))}/>}
      <div className="stock-badge">
        <b>{fault?'CPU · final top view':engine?'WebGPU · +Z':'Preparing WebGPU…'}</b>
        <span>{data.width} × {data.height} · {data.pitch} mm</span>
      </div>
      {!fault && <div className="stock-key">
        {layer==='Deviation' && <div><b>Excess stock</b><b>Within envelope</b><b>Possible gouge</b></div>}
        {layer==='Stock' && !tool?'Drag to orbit · Wheel to zoom':legend[layer]}
      </div>}
    </div>
    {fault ? <p className="stock-status" role="status" title={fault}>WebGPU playback unavailable. Showing the CPU result. Use Replay for the moving toolpath.</p> : <>
      <div className="stock-controls">
        <div className="stock-transport">
          <button className="cam-primary" disabled={!engine} onClick={()=>{
            if(layer==='Finished CAD')setLayer('Stock');
            if(done)seek(0);
            play(!running);
          }}>{running?'Pause':done?'Restart':'Play'}</button>
          <button aria-label="Previous pass" onClick={()=>jump(data.passes[Math.max(0,pass-1)].distance)}>←</button>
          <select aria-label="Stock pass" value={pass} onChange={e=>jump(data.passes[Number(e.target.value)].distance)}>
            {data.passes.map((p,i)=><option key={i} value={i}>{String(i+1).padStart(2,'0')} · {p.name}</option>)}
          </select>
          <button aria-label="Next pass" onClick={()=>jump(data.passes[pass+1]?.distance ?? data.length)}>→</button>
          <select aria-label="Playback speed" value={rate} onChange={e=>setRate(Number(e.target.value))}>
            {[.25,.5,1,2,4].map(r=><option key={r} value={r}>{r}×</option>)}
          </select>
          <span>T{cursor.tool.slot} · {cursor.tool.name} · Ø{cursor.tool.cutter.diameter}</span>
        </div>
        <div className="stock-track">
          <button onClick={()=>jump(0)}>Blank</button>
          <div>{data.passes.slice(1).map(p=><i key={p.first} style={{left:100*p.distance/data.length+'%'}}/>)}
            <input aria-label="Stock travel" type="range" min={0} max={data.length} step="any" value={position}
              onChange={e=>jump(e.target.valueAsNumber)}/>
          </div>
          <output>{(100*position/data.length).toFixed(1)}%</output>
          <button onClick={()=>jump(data.length)}>Finish</button>
        </div>
      </div>
      <div className="stock-status">
        <span>{done?'Complete':cursor.move.kind} · {(position/1000).toFixed(2)} m travel · Z {cursor.position[2].toFixed(2)} mm</span>
        {report && <span className={report.different?'stock-diff':''} title={report.checkpoints+' cached pass boundaries · Max |ΔZ| '+report.max.toFixed(5)+' mm · Volume difference '+report.volumeDelta.toFixed(3)+' mm³'}>
          Final GPU vs CPU · {report.different.toLocaleString()} cells differ by &gt;0.001 mm</span>}
      </div>
    </>}
  </section>;
}

export default function StockPlayer({result,bookmark}:{result:Result} & Bookmark) {
  const data=useMemo(()=>{
    try {return timeline(result);} catch(e){return String(e);}
  },[result]);
  return typeof data==='string'?<div className="cam-issues" role="alert">{data} Use Replay to inspect the program.</div>:<Player data={data} bookmark={bookmark}/>;
}
