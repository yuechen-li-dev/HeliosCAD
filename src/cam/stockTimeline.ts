import type { Result } from './bearingMount';

type Point = { x: number; y: number };
type Pose = { xy: Point; z: number };
type Move = {
  kind: string; mode: 'Feed' | 'Rapid' | 'State'; length: number;
  operation: string; stage: string; tool: string;
  from: Pose; to: Pose; center: Point | null; sweep: number;
};
export interface Assembly {
  name: string; slot: number; stickout: number; holderDiameter: number;
  cutter: { diameter: number; fluteLength: number; kind: string; tipDiameter: number | null; pointAngle: number | null };
}
interface Program {
  origin: [number,number,number]; tools: Assembly[]; axis: string;
  program: { events: Move[] };
}
type Blank = { width: number; depth: number; top: number; bottom: number };
type Surface = NonNullable<Result['build']['surface']>;
export const tileSize = 16;
export const stride = 16;

export function decodeSurface({width,height,runs}: Surface) {
  const n = width*height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 3 || height < 3 || n > 2_000_000)
    throw new Error('Unsupported stock grid.');
  const bytes = Uint8Array.from(atob(runs), c => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const fields = new Float32Array(n*2);
  let at = 0;
  for (let i = 0; i < bytes.length; i += 12) {
    const count = view.getUint32(i,true);
    const target = view.getFloat32(i+4,true), replay = view.getFloat32(i+8,true);
    if (!count || at+count > n || !Number.isFinite(target+replay)) throw new Error('Invalid stock samples.');
    fields.fill(target,at,at+count);
    fields.fill(replay,n+at,n+at+count);
    at += count;
  }
  if (at !== n) throw new Error('Incomplete stock samples.');
  return fields;
}

// The compiler owns pass order, tool geometry, the STEP target and all acceptance tests.
// The playhead is in mm along the ordered program, including traverses.
export function timeline({job,build}: Result) {
  const surface = build.surface;
  const { removal, setups } = job as unknown as { removal: {blank: Blank}; setups: Program[] };
  const setup = setups[0];
  if (!surface || !job.canPost || !job.verification?.verified || setups.length!==1 || setup.axis!=='+Z')
    throw new Error('Verify a single +Z job with the current runtime to preview stock.');
  const {width,height} = surface, {blank} = removal;
  const pitch = job.verification.pitch;
  if (Math.abs(blank.width-width*pitch)>1e-6 || Math.abs(blank.depth-height*pitch)>1e-6)
    throw new Error('Stock and verification grid dimensions differ.');
  const fields = decodeSurface(surface);
  const [x,y,z] = setup.origin;
  const tools = new Map(setup.tools.map(t => [t.name,t]));
  const passes: { name:string; first:number; distance:number; tool: Assembly }[] = [];
  const moves: Move[] = [], offsets: number[] = [];
  let length = 0;
  for (const m of setup.program.events) {
    if (m.kind === 'Begin') {
      const tool = tools.get(m.tool);
      if (!tool) throw new Error('Unknown tool in motion program.');
      passes.push({name: m.operation+' · '+m.stage, first:moves.length, distance:length, tool});
    }
    if (m.mode==='State' || !m.length) continue;
    offsets.push(length);
    moves.push(m);
    length += m.length;
  }
  if (!moves.length || !passes.length) throw new Error('No replayable motion.');
  const records = new Float32Array(moves.length*stride);
  const columns = Math.ceil(width/tileSize), rows = Math.ceil(height/tileSize);
  const bins = Array.from({length:columns*rows},(): number[] => []);
  moves.forEach((m,i) => {
    const tool = tools.get(m.tool)!.cutter;
    const {from,to,center,sweep} = m;
    const ax=from.xy.x+x, ay=from.xy.y+y, bx=to.xy.x+x, by=to.xy.y+y;
    const cx=(center?.x ?? 0)+x, cy=(center?.y ?? 0)+y;
    const radius=tool.diameter/2;
    const arc=center ? Math.hypot(ax-cx,ay-cy) : 0;
    const rise=tool.pointAngle ? 1/Math.tan(tool.pointAngle*Math.PI/360) : 0;
    records.set([ax,ay,bx,by,cx,cy,sweep,arc,from.z+z,to.z+z,radius,rise,
      (tool.tipDiameter ?? 0)/2,m.length,0,0],i*stride);
    if (m.mode!=='Feed' || Math.min(from.z,to.z)+z>blank.top) return;
    // Bin conservative XY envelopes. Preserve event order within every tile.
    const tile = (a:number,size:number) => Math.floor((a+size/2)/(tileSize*pitch));
    const left=tile((center?cx-arc:Math.min(ax,bx))-radius,blank.width);
    const right=tile((center?cx+arc:Math.max(ax,bx))+radius,blank.width);
    const low=tile((center?cy-arc:Math.min(ay,by))-radius,blank.depth);
    const high=tile((center?cy+arc:Math.max(ay,by))+radius,blank.depth);
    for(let v=Math.max(0,low);v<=Math.min(rows-1,high);v++)
      for(let u=Math.max(0,left);u<=Math.min(columns-1,right);u++) bins[v*columns+u].push(i);
  });
  const index = new Uint32Array(bins.reduce((s,b)=>s+b.length,bins.length+1));
  let next=bins.length+1;
  bins.forEach((b,i)=>{index[i]=next;index.set(b,next);next+=b.length;});
  index[bins.length]=next;
  function seek(distance:number) {
    const d = Math.max(0,Math.min(distance,length));
    let i=offsets.length-1;
    while(i>0 && offsets[i]>d) i--;
    let pass=passes.length-1;
    while(pass>0 && passes[pass].first>i) pass--;
    const m=moves[i], a=m.from, b=m.to;
    const t=Math.min(1,(d-offsets[i])/m.length);
    let px=a.xy.x+t*(b.xy.x-a.xy.x), py=a.xy.y+t*(b.xy.y-a.xy.y);
    if (m.center) {
      const dx=a.xy.x-m.center.x, dy=a.xy.y-m.center.y;
      const angle=m.sweep*t;
      px=m.center.x+dx*Math.cos(angle)-dy*Math.sin(angle);
      py=m.center.y+dy*Math.cos(angle)+dx*Math.sin(angle);
    }
    return {i,t,pass,tool:tools.get(m.tool)!,move:m,position:[px+x,py+y,a.z+z+t*(b.z-a.z)]};
  }
  return { blank, pitch, width, height, cells:width*height, fields, records, index, columns, rows,
    moves, passes, length, seek, removed:job.verification.removed };
}
export type Timeline = ReturnType<typeof timeline>;
