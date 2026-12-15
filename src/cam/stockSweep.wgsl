// One workgroup per indexed tile. Each invocation owns one column.
// Coordinates are part mm. No atomics, readbacks or motion-order races.
struct Stroke {
  ends: vec4f, // from XY, to XY
  arc: vec4f,  // center XY, signed sweep, radius
  tool: vec4f, // from Z, to Z, cutter radius, point rise
  tip: vec4f,  // flat radius, feed length
}
struct Range {
  size: vec4u, // width, height, first motion, current motion
  cut: vec4f,  // pitch, bottom, top, fraction
}
@group(0) @binding(0) var<uniform> frame: Range;
@group(0) @binding(1) var<storage,read> strokes: array<Stroke>;
@group(0) @binding(2) var<storage,read> bins: array<u32>;
@group(0) @binding(3) var<storage,read_write> stock: array<f32>;
@group(0) @binding(4) var<storage,read_write> visible: array<vec2f>;

// Same flat disk, last contact on descending ramps and axial tip profile as CutterStroke.
fn height(p:vec2f, m:Stroke, fraction:f32, before:f32) -> f32 {
  let floorZ = min(m.tool.x, mix(m.tool.x,m.tool.y,fraction));
  if (floorZ>=before || fraction<=0.) {return before;}
  let a=m.ends.xy;
  let u=p-a;
  var d2=dot(u,u);
  var z=floorZ;
  if (m.arc.w>0.) {
    let v=p-m.arc.xy;
    let radial=length(v)-m.arc.w;
    if (abs(radial)>m.tool.z) {return before;}
    let arm=a-m.arc.xy;
    let sweep=m.arc.z*fraction;
    let end=select(vec2f(arm.x*cos(sweep)-arm.y*sin(sweep),arm.x*sin(sweep)+arm.y*cos(sweep)),
                   m.ends.zw-m.arc.xy, fraction==1.);
    // Oriented half planes avoid atan2 precision loss around the 0/2pi seam.
    let afterStart=(arm.x*v.y-arm.y*v.x)*sign(sweep)>=0.;
    let beforeEnd=(v.x*end.y-v.y*end.x)*sign(sweep)>=0.;
    let inside=select(afterStart && beforeEnd,afterStart || beforeEnd,abs(sweep)>3.14159265);
    d2=select(min(d2,dot(v-end,v-end)),radial*radial,inside);
  } else {
    let line=(m.ends.zw-a)*fraction;
    let l2=dot(line,line);
    if(l2>0.) {
      let along=dot(u,line);
      let off=u-line*clamp(along/l2,0.,1.);
      d2=dot(off,off);
      if(m.tool.x>floorZ){
        let cross=u.x*line.y-u.y*line.x;
        let reach=sqrt(max(0.,m.tool.z*m.tool.z*l2-cross*cross));
        z=mix(m.tool.x,floorZ,clamp((along+reach)/l2,0.,1.));
      }
    }
  }
  if(d2>m.tool.z*m.tool.z){return before;}
  return min(before,max(frame.cut.y,z+m.tool.w*max(0.,sqrt(d2)-m.tip.x)));
}

@compute @workgroup_size(16,16)
fn sweep(@builtin(global_invocation_id) id:vec3u, @builtin(workgroup_id) tile:vec3u) {
  let size=frame.size.xy;
  if(any(id.xy>=size)){return;}
  let k=id.y*size.x+id.x;
  let p=(vec2f(id.xy)+.5-vec2f(size)*.5)*frame.cut.x;
  let b=tile.y*((size.x+15u)/16u)+tile.x;
  let last=frame.size.w;
  var z=select(stock[k],frame.cut.z,frame.size.z==0u);
  var shown=z;
  var fresh=0.;
  var lo=bins[b];
  var hi=bins[b+1];
  while(lo<hi){
    let mid=(lo+hi)/2;
    if(bins[mid]<frame.size.z){lo=mid+1;}else{hi=mid;}
  }
  for(var j=lo;j<bins[b+1];j++){
    let i=bins[j];
    if(i>last){break;}
    let m=strokes[i];
    if(i==last){
      shown=height(p,m,frame.cut.w,z);
      let previous=max(0.,frame.cut.w-1./max(.001,m.tip.y));
      fresh=height(p,m,previous,z)-shown;
    }else{
      z=height(p,m,1.,z);
      shown=z;
    }
  }
  // Keep the complete prefix independent of the partially played stroke.
  stock[k]=z;
  visible[k]=vec2f(shown,fresh);
}
