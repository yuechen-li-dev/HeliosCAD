struct View {
  vp: mat4x4f,
  size: vec4u, // columns, rows, sample stride, display
  scale: vec4f, // pitch, bottom, top, radial scale
  tip: vec4f,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage,read> stock: array<vec2f>;
@group(0) @binding(2) var<storage,read> reference: array<f32>;

struct Vertex {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) color: vec3f,
}
fn indexAt(xy:vec2i) -> u32 {
  let q=vec2u(clamp(xy,vec2i(0),vec2i(view.size.xy)-1));
  return q.x+q.y*view.size.x;
}
@vertex fn surface(@builtin(vertex_index) vertex:u32) -> Vertex {
  let size=view.size.xy;
  let step=view.size.z;
  let grid=(size+step-1)/step+2;
  let loc=vec2u(vertex%grid.x,vertex/grid.x);
  let cell=max(loc,vec2u(1))-1u;
  let pixel=min(cell*step,size-1u);
  let xy=(vec2f(pixel)+.5-vec2f(size)*.5)*view.scale.x;
  let k=pixel.y*size.x+pixel.x;
  let mode=view.size.w;
  var z=select(stock[k].x,reference[k],mode==3);
  if(any(loc==vec2u(0)) || any(loc==grid-1u)){
    z=view.scale.y;
  }
  let clampedXY=select(xy,-vec2f(size)*.5*view.scale.x,loc==vec2u(0));
  let pos=vec3f(select(clampedXY,vec2f(size)*.5*view.scale.x,loc==grid-1u),z);
  return Vertex(view.vp*vec4f(pos,1.),pos,vec3f(0.));
}
@vertex fn tool(@location(0) point:vec3f,@location(1) color:vec3f) -> Vertex {
  let pos=point+view.tip.xyz;
  return Vertex(view.vp*vec4f(pos,1.),pos,color);
}
@fragment fn shade(v:Vertex) -> @location(0) vec4f {
  var n=normalize(cross(dpdy(v.world),dpdx(v.world)));
  let light=normalize(vec3f(-.45,-.38,1.));
  let steel=vec3f(.73,.82,.85);
  let mode=view.size.w;
  if(v.color.r>0.){
    let intensity=.51+.46*max(0.,dot(n,light))+.10*abs(n.x);
    let glint=pow(abs(dot(n,normalize(vec3f(.4,-.92,.05)))),16.);
    return vec4f(v.color*intensity+.24*glint,1.);
  }
  var col=vec2i(floor(v.world.xy/view.scale.x+vec2f(view.size.xy)*.5));
  let wall=abs(n.z)<.2;
  if(wall){
    // Reconstruct the direction of a steep wall across several columns.
    // A single triangle normal follows the staircase of the sampled rim.
    var gradient=vec2f(0.);
    for(var j=0;j<16;j++){
      let a=f32(j)*.39269908;
      let dir=vec2f(cos(a),sin(a));
      let other=col+vec2i(round(5.*dir));
      let k=indexAt(other);
      let z=select(stock[k].x,reference[k],mode==3);
      if(any(other<vec2i(0)) || any(other>=vec2i(view.size.xy)) || z<v.world.z){gradient+=dir;}
    }
    if(length(gradient)>1.){n=vec3f(normalize(gradient),0.);}
    // Sample the solid side of a wall, not the adjacent empty column.
    col-=vec2i(round(n.xy*f32(view.size.z)));
  }
  let intensity=.51+.46*max(0.,dot(n,light))+.10*abs(n.x);
  let i=indexAt(col);
  let z=stock[i].x;
  var color=select(steel,vec3f(.54,.65,.7),z>=view.scale.z-.0001);
  if(mode==3){color=vec3f(.41,.79,.78);}
  var gouge=false;
  if(mode==1){
    // The verifier uses the local STEP envelope at discontinuities.
    var low=reference[i]; var high=low;
    for(var y=-1;y<=1;y++){
      for(var x=-1;x<=1;x++){
        let h=reference[indexAt(col+vec2i(x,y))];
        low=min(low,h); high=max(high,h);
      }
    }
    color=vec3f(.28,.65,.62);
    if(z>high+.001){color=mix(vec3f(.99,.83,.37),vec3f(1.,.39,.1),min(1.,(z-high)/5.));}
    gouge=z<low-.001;
    if(gouge){color=vec3f(1.,.06,.24);}
  }
  if(mode==2){
    color=vec3f(.34,.51,.59);
    let gap=abs(distance(v.world.xy,view.tip.xy)-view.tip.w);
    if(gap<.25){color=vec3f(1.,.75,.33);}
    if(stock[i].y>.0001){color=vec3f(.22,1.,.71);}
  }
  if(v.world.z<=view.scale.y+.00001 && !gouge){discard;}
  // Short-range height occlusion makes the hub, recesses and side walls
  // readable even when adjacent planes share a material.
  var shadeFactor=1.;
  if((mode==0 || mode==3) && !wall){
    var occluded=0.;
    for(var axis=0;axis<4;axis++){
      let dir=array<vec2i,4>(vec2i(-1,0),vec2i(1,0),vec2i(0,1),vec2i(0,-1))[axis];
      for(var sample=1;sample<=4;sample++){
        let offset=sample*sample*2;
        let k=indexAt(col+dir*offset);
        let higher=select(stock[k].x,reference[k],mode==3)-v.world.z;
        occluded+=clamp(higher/(f32(offset)*view.scale.x),0.,1.);
      }
    }
    shadeFactor-=min(.23,occluded*.032);
  }
  return vec4f(color*intensity*shadeFactor,1.);
}

// A live, top-down detail of the same cells. At full-part scale the
// last millimetre of contact can project to only one or two pixels.
@vertex fn lens(@builtin(vertex_index) i:u32) -> Vertex {
  let uv=vec2f(f32(i&1u),f32(i>>1u))*2.-1.;
  return Vertex(vec4f(uv,0.,1.),vec3f(uv,0.),vec3f(0.));
}
@fragment fn inspect(v:Vertex) -> @location(0) vec4f {
  let uv=v.world.xy;
  let xy=view.tip.xy+uv*view.tip.w*1.45;
  let pixel=vec2i(floor(xy/view.scale.x+vec2f(view.size.xy)*.5));
  let cell=stock[indexAt(pixel)];
  let r=length(uv);
  if(r>1.){discard;}
  var color=vec3f(.07,.13,.16);
  if(all(pixel>=vec2i(0)) && all(pixel<vec2i(view.size.xy)) && cell.x>view.scale.y){
    color=vec3f(.19,.29,.35)+.18*(cell.x-view.scale.y)/(view.scale.z-view.scale.y);
  }
  if(r<1./1.45){color+=vec3f(.06,.05,.03);}
  if(abs(r-1./1.45)<.013){color=vec3f(1.,.75,.33);}
  if(cell.y>.0001 && all(pixel>=vec2i(0)) && all(pixel<vec2i(view.size.xy))){color=vec3f(.22,1.,.71);}
  if(r>.984){color=vec3f(.47,.64,.67);}
  return vec4f(color,1.);
}
