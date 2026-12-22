// Run explicitly at authoring time. Geometry, projection, lighting and motion all live here.
import {writeFileSync} from "node:fs"
import {graph,buffer} from "../../src/gpu-graph.mjs"
let seed=24122026
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
const noise=()=>rand()+rand()+rand()-1.5, tau=2*Math.PI
const palette=[[1,.17,.37],[1,.33,.52],[1,.44,.61],[1,.53,.29],[1,.72,.43],[1,.88,.79]]
const buffers={},draws=[]
function material(name,data,shape,vertex,fragment,mode="add"){
  const g=graph(),p=graph(),out=vertex(g),pixel=fragment(p)
  const desc={kind:shape,buffer:name,stride:48,blend:mode,depth:mode!=="add",vertex:g.nodes,
    position:g.ref(out.position),color:g.ref(out.color),fragment:p.nodes,output:p.ref(pixel)}
  if(shape==="points"){desc.size=g.ref(out.size);desc.maxSize=name==="halo"?160:name==="sparkles"?52:16}
  buffers[name]=buffer(data);draws.push(desc)
}
function sprite(p){
  const {mul,add,exp,dot,sw,vec}=p,uv=p.uv(),c=p.color(),r=dot(uv,uv)
  const falloff=add(exp(mul(-19,r)),mul(.135,exp(mul(-4.4,r))))
  return vec(sw(c,"xyz"),mul(sw(c,"w"),falloff))
}
function flare(p){
  const {abs,min,sw,exp,mul,add,vec}=p,u=abs(p.uv()),r=p.length(u),c=p.color()
  const arms=mul(exp(mul(-105,min(sw(u,"x"),sw(u,"y")))),p.pow(p.saturate(p.sub(1,r)),2.8))
  return vec(sw(c,"xyz"),mul(sw(c,"w"),add(arms,mul(.47,exp(mul(-12,r))))))
}
function project(g,x,y,z,hover=false){
  const {div,mul,add,sub,vec,sw}=g,view=g.viewport(),pointer=g.pointer()
  const aspect=div(sw(view,"y"),sw(view,"x")),scale=g.min(1,div(1.25,aspect))
  const w=sub(1,mul(z,.19)),depth=mul(w,sub(.5,mul(z,.42)))
  let xy=mul(vec(mul(x,aspect),sub(y,mul(.145,z))),scale)
  if(hover){
    const d=sub(div(xy,w),sw(pointer,"xy")),force=mul(sw(pointer,"z"),g.exp(mul(-68,g.dot(d,d))))
    xy=add(xy,mul(force,add(mul(d,.76),mul(vec(sw(d,"y"),g.sub(0,sw(d,"x"))),.4))))
  }
  return vec(xy,depth,w)
}
const foliage=[],glints=[],dust=[],rings=[],snow=[],meteor=[],jewels=[]
const spread=(x,y,z,size,tint,alpha)=>{
  const r=.645*rand()**.82,a=9*r+tau*Math.floor(3*rand())/3+noise()*.54,b=noise()*.12
  return [x,y,z,size,...tint,alpha,r*Math.cos(a)+b*.48,r*Math.sin(a)+b,b,tau*rand()]
}
// Curved boughs with uneven forks, hanging tips and sparse needles between the tiers.
const branches=[]
for(let k=0;k<13;k++){
  const t=(k+.7)/13,n=8+k
  for(let j=0;j<n;j++)branches.push({t,a:tau*(j/n+.376*k)+noise()*.19,r:(.024+.55*t)*(.86+rand()*.21),h:noise()*.04})
}
for(let i=0;i<30000;i++){
  const b=branches[Math.floor(branches.length*rand()**.76)],{t}=b
  const u=.09+.91*rand()**.48,s=rand()<.5?-1:1,fork=rand()**2
  const a=b.a+s*fork*(.30*(1-u)+.04)+noise()*.063+.12*Math.sin(4*u)
  const r=b.r*(u+.055*noise()),x=r*Math.cos(a),z=r*Math.sin(a)
  const y=.708-1.35*t+b.h+(.085+.175*t)*((1-u)**1.38-.34*Math.sin(u*2.93))+.032*noise()-.034*fork
  const tint=palette[Math.floor(rand()**1.2*6)],size=3.7+rand()**3*7.6,alpha=.18+rand()**2*.8
  foliage.push(...spread(x,y,z,size,tint,alpha))
  if(i%130===0)glints.push(...spread(x,y,z,10+rand()**3*36,[1.6,1.23,.96],rand()*.8+.23))
}
function canopy(g){
  const {mul,add,sw,vec,mix,cos,sin}=g,a=g.attr(0),c=g.attr(1),d=g.attr(2),phase=sw(d,"w"),e=g.uniform("expansion")
  const t=g.time(),orbit=add(mul(t,.115),mul(e,add(4.1,mul(phase,.49))))
  const x=sw(a,"x"),z=sw(a,"z"),spin=add(mul(t,-.13),mul(g.sub(1,e),orbit))
  const dx=sw(d,"x"),dy=sw(d,"y"),dz=sw(d,"z")
  const rx=mix(g.sub(mul(x,cos(orbit)),mul(z,sin(orbit))),g.sub(mul(dx,cos(spin)),mul(dy,sin(spin))),e)
  const ry=mix(sw(a,"y"),add(mul(dx,sin(spin)),mul(dy,cos(spin))),e)
  const rz=mix(add(mul(x,sin(orbit)),mul(z,cos(orbit))),dz,e)
  const twinkle=add(.77,mul(.39,sin(add(mul(t,add(1.2,mul(phase,.42))),phase))))
  const front=g.saturate(add(.64,mul(rz,1.7))),gain=mul(twinkle,add(.19,mul(.85,front)))
  const rgb=mix(sw(c,"xyz"),mul(sw(c,"zyx"),vec(.97,.85,1.4)),mul(e,.58))
  return {position:project(g,rx,ry,rz,true),color:vec(mul(rgb,mul(gain,1.48)),sw(c,"w")),size:mul(sw(a,"w"),add(.9,mul(.48,rz)))}
}
material("branches",foliage,"points",canopy,sprite)
material("sparkles",glints,"points",canopy,flare)
for(let i=0;i<4300;i++){
  const fuzz=rand()<.25?.026:.005
  dust.push(rand(),noise()*fuzz,noise()*fuzz,i%2,1.65,1.89,2.46,.44+rand()*.55,4.1+rand()**3*5.4,rand()*tau,0,0)
}
material("ribbons",dust,"points",g=>{
  const {add,mul,sub,sw,sin,cos}=g,a=g.attr(0),t=g.time(),e=g.uniform("expansion")
  const v=g.frac(sub(sw(a,"x"),mul(t,.037))),angle=add(add(mul(v,18.8),mul(sw(a,"w"),3.14159)),mul(t,.115))
  const r=add(add(.04,mul(v,.58)),sw(a,"y")),z=mul(r,sin(angle))
  const height=add(sub(.682,mul(v,1.34)),add(sw(a,"z"),mul(.019,sin(mul(angle,2)))))
  const shine=mul(add(.64,mul(.39,cos(add(sw(g.attr(2),"y"),mul(t,3))))),g.saturate(add(.7,mul(z,2.4))))
  return {position:project(g,mul(r,cos(angle)),height,z,true),color:mul(g.attr(1),mul(shine,sub(1,e))),size:sw(g.attr(2),"x")}
},sprite)
for(let i=0;i<2600;i++)rings.push(rand()*tau,(i%2?.51:.65)+noise()*(i%5?.006:.043),i%2?.16:-.093,rand()**2*6+3.6,...palette[i%6],rand()*.74+.17,noise()*.012,rand()*tau,0,0)
material("rings",rings,"points",g=>{
  const {mul,add,sw}=g,a=g.attr(0),t=g.time(),angle=add(sw(a,"x"),mul(t,sw(a,"z"))),r=sw(a,"y")
  return {position:project(g,mul(g.cos(angle),r),add(-.751,sw(g.attr(2),"x")),mul(r,g.sin(angle))),
    color:mul(g.attr(1),add(.79,mul(.38,g.sin(add(sw(g.attr(2),"y"),mul(t,2)))))),size:sw(a,"w")}
},sprite)
for(let i=0;i<540;i++)snow.push(rand()*1.93-.965,rand(),rand()**3,rand()*tau,1,1.04,1.23,.14+rand()*.61,0,0,0,0)
material("snow",snow,"points",g=>{
  const {mul,add,sub,sw,vec}=g,a=g.attr(0),t=g.time(),d=sw(a,"z"),y=sub(1,mul(2,g.frac(add(sw(a,"y"),mul(t,add(.029,mul(.054,d)))))))
  const x=add(sw(a,"x"),mul(.045,g.sin(add(sw(a,"w"),mul(t,.75)))))
  return {position:vec(x,y,.45,1),color:mul(g.attr(1),sub(1,g.smoothstep(.8,1,g.max(g.abs(x),g.abs(y))))),size:add(2.2,mul(d,9.7))}
},sprite)
for(let i=0;i<72;i++)meteor.push(i/72,0,0,0,1.1,1.15,1.5,1-i/72,0,0,0,0)
material("meteor",meteor,"points",g=>{
  const {mul,sub,sw,vec}=g,d=sw(g.attr(0),"x"),t=sub(mul(14,g.frac(g.add(.47,mul(.078,g.time())))),mul(d,.36))
  return {position:vec(sub(1,mul(2,t)),sub(.96,mul(t,.67)),.5,1),color:mul(g.attr(1),g.saturate(mul(4,sub(1,t)))),size:sub(7,mul(d,5))}
},sprite)
// Raised facets around a polygonal rim, with separate local offsets for the orbiting jewels.
function gem(center,r,outline,tint,star=false){
  const vertex=(p,gain)=>jewels.push(...center,star?1:0,...p.map(q=>q*r),0,...tint.map(c=>c*gain),1)
  for(let i=0;i<outline.length;i++){
    const a=outline[i],b=outline[(i+1)%outline.length],light=(i%2?.42:1.14)+.46*(1+a[1])
    vertex([0,0,.58],light*1.86);vertex([...a,0],light*.66);vertex([...b,0],light)
    vertex([0,0,-.58],.5);vertex([...b,0],.65);vertex([...a,0],.32)
  }
}
const polar=(n,fn)=>Array.from({length:n},(_,k)=>fn(k*tau/n,k))
gem([0,.804,0],.102,polar(10,(a,k)=>[Math.sin(a)*(k%2?.428:1),Math.cos(a)*(k%2?.428:1)]),[1.9,1.08,.39],true)
const heart=polar(24,a=>[Math.sin(a)**3,(13*Math.cos(a)-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a))/16])
for(let i=0;i<46;i++){
  const t=.145+.832*((i+.5)/46)**.78,a=i*2.39996,r=.03+.546*t,h=.69-1.35*t
  const center=[r*Math.cos(a),h,r*Math.sin(a)],s=.021+.016*rand()
  switch((i+Math.floor(i/6))%4){
    case 0:gem(center,s,heart,[1.55,.065,.24]);break
    case 1:gem(center,s,[[0,1.36],[.72,.32],[.68,-.11],[0,-1.22],[-.68,-.11],[-.72,.32]],[.69,1.05,1.67]);break
    case 2:
      for(const d of [-1,1]){
        gem(center,s,[[0,0],[1.16*d,.69],[1.32*d,.15],[1.16*d,-.49]],[1.4,.19,.35])
        gem(center,s,[[0,0],[.81*d,-1.05],[.48*d,-.9],[.29*d,-1.21]],[1.5,.26,.33])
      }
      gem(center,s*.31,polar(8,a=>[Math.cos(a),Math.sin(a)]),[2,1.5,.68]);break
    default:gem(center,s,polar(16,a=>[Math.cos(a),Math.sin(a)]),[1.23,.67,.37]);break
  }
}
material("jewels",jewels,"triangles",g=>{
  const {sw,mul,add,sub,vec,sin,cos}=g,a=g.attr(0),b=g.attr(1),t=g.time(),angle=mul(t,.115),star=sw(a,"w")
  const x=sub(mul(sw(a,"x"),cos(angle)),mul(sw(a,"z"),sin(angle))),z=add(mul(sw(a,"x"),sin(angle)),mul(sw(a,"z"),cos(angle)))
  const bob=mul(star,mul(.012,sin(mul(t,1.8)))),yaw=mul(.48,sin(t))
  const dx=add(mul(sw(b,"x"),cos(yaw)),mul(sw(b,"z"),sin(yaw)))
  const opacity=mul(g.smoothstep(-.13,.09,add(z,star)),sub(1,g.uniform("expansion")))
  return {position:project(g,add(x,dx),add(add(sw(a,"y"),sw(b,"y")),bob),add(z,sw(b,"z"))),color:vec(sw(g.attr(2),"xyz"),opacity)}
},p=>p.color(),"alpha")
const stars=[]
for(let i=0;i<6;i++)stars.push(0,.804,0,i<2?160:54,2,1.72,1.21,.68,0,0,0,0)
material("halo",stars,"points",g=>{
  const {sw,mul,add,sub}=g,t=g.time()
  return {position:project(g,0,add(.804,mul(.012,g.sin(mul(t,1.8)))),0),size:sw(g.attr(0),"w"),
    color:mul(g.attr(1),mul(add(.87,mul(.21,g.cos(mul(2.5,t)))),sub(1,g.uniform("expansion"))))}
},flare)
const main={uniforms:{expansion:{min:0,max:1,default:0}},draws,post:{bloom:[.24,.31,.39,.41],exposure:1.35}}
writeFileSync(new URL("gpu.json",import.meta.url),JSON.stringify({version:1,buffers,scenes:{main}}))
