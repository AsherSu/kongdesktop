import {widget, kong, useState, usePersistentState, useRef} from "@kong/widget"
import type {JSX, CanvasContext, CanvasFrame} from "@kong/widget"

// Keep JSX at the node boundary so the offline build can use Node's TS stripper.
type Tags=JSX.IntrinsicElements
const stack=(p:Tags["stack"]) => <stack {...p}/>
const panel=(p:Tags["panel"]) => <panel {...p}/>
const text=(p:Tags["text"]) => <text {...p}/>
const image=(p:Tags["image"]) => <image {...p}/>
const canvas=(p:Tags["canvas"]) => <canvas {...p}/>
const box=(x:number,y:number,w:number,h:number,styles="")=>({
  left:Math.round(x),top:Math.round(y),class:"w-["+Math.max(1,Math.round(w))+"px] h-["+Math.max(1,Math.round(h))+"px] "+styles
})
const bg=(color:string)=>"bg-["+color+"] "
const clamp=(v:number)=>Math.min(100,Math.max(0,v))
const centers=[40,108,184]
const art=[[6,4,69,50],[76,30,65,41],[141,3,86,51]]
const skeleton=[
  [[40,70,39,61,43,52,43,35,38,16],[41,56,31,49,21,44,15,33],[31,49,29,29],[43,52,55,46,63,33],[43,35,53,23]],
  [[108,69,106,56,112,40],[106,61,94,55,88,60],[106,56,99,46],[107,62,121,52,129,59]],
  [[184,70,184,58,176,51,165,48,152,33],[176,51,171,32,177,18],[184,58,187,43,184,16],[184,58,202,50,215,34],[202,50,199,24]]
]
type Flake={x:number,y:number,dx:number,dy:number,age:number,c:string}
function blossom(c:CanvasContext){
  const pattern=["..pp.pp..",".plppplp.","..lplpl..","ppplllppp","plllglllp",".ppplppp.","..plplp..",".plp.plp.","..p...p.."]
  pattern.forEach((r,y)=>r.split("").forEach((s,x)=>{
    if(s!==".")c.fillRect(x,y,1,1,s==="g"?"#d88522":s==="p"?"#e18199":"#ffbfca")
  }))
}
export default widget({size: [768, 468],state:{version:1}},()=>{
  const W=kong.viewport.width,H=kong.viewport.height
  const [dark,theme]=usePersistentState("night",false)
  const [count,save]=usePersistentState("shakes",88633)
  const [weather,toggle]=useState(false)
  const [speed,wind]=useState(40),[gust,gusts]=useState(45)
  const [dir,turn]=useState(1),[bones,show]=useState(false)
  const [held,hold]=useState(-1),[last,kick]=useState(-1)
  const [falling,setFalling]=useState(false)
  const fx=useRef({t:0,start:0,long:false,seq:0,seed:1337,next:0,leaves:[] as Flake[]}).current
  const paper=dark?"#1c1e24":"#f1f1f3",ink=dark?"#fafafa":"#191a1e"
  const card=dark?"#2c2f37":"#ffffff",sub=dark?"#bdc2ce":"#666973"
  const track=dark?"#414450":"#ececf0",off=dark?"#545865":"#c9cbd1"
  const tiny=W<310||H<227, narrow=W<640,short=H<355
  const dock=tiny?0:short?52:104
  const head=tiny?0:short?46:92
  const unit=Math.min(W/232,(H-head-dock-8)/80)
  const s=unit>=2?Math.floor(unit):Math.max(.23,unit)
  const X=Math.round((W-232*s)/2),Y=Math.round(head+(H-head-dock-80*s)/2)-2
  const breeze=weather?dir*speed/100:0
  function random(){
    fx.seed=(Math.imul(fx.seed,1664525)+1013904223)>>>0
    return fx.seed/4294967296
  }
  function drop(i:number,d:number){
    if(fx.leaves.length>=28)fx.leaves.shift()
    const x=centers[i]+d*(8+random()*(i===2?25:16))
    fx.leaves.push({x,y:(i===1?44:22)+random()*18,dx:d*(5+random()*13),dy:-random()*15,age:0,
      c:["#ef96ab","#88a936","#e5852b"][i]})
  }
  function shake(i:number){
    if(fx.long){fx.long=false;return}
    const side=fx.seq++%2?1:-1
    kick(i);save(n=>n+1);setFalling(true)
    for(let j=0;j<11;j++)drop(i,j<7?side:-side)
  }
  function preset(v:number){wind(v);gusts(v===40?45:85);toggle(true)}
  function button(x:number,y:number,w:number,h:number,label:string,onPress:()=>void,
    color=card,fg=ink,style="text-sm font-bold"){
    return text({...box(x,y,w,h,"rounded-full "+bg(color)+style+" text-["+fg+"]"),children:label,onPress})
  }
  function label(x:number,y:number,w:number,h:number,caption:string,style="text-sm",color=ink){
    return text({...box(x,y,w,h,style+" text-["+color+"]"),children:caption})
  }
  function sw(x:number,y:number,on:boolean,action:()=>void){
    return stack({...box(x,y,38,22,"rounded-full "+bg(on?"#34c759":off)),onPress:action,children:
      panel({...box(on?18:2,2,18,18,"rounded-full bg-[#ffffff]")})})
  }
  function tree(i:number){
    const [x,y,w,h]=art[i]
    const amp=s*(i===1?.74:1)
    const move=breeze*amp*5.6
    const force=move*(.06+gust*.0026)
    const active=held===i
    const side=fx.seq%2?-1:1
    function layer(j:number){
      const a=move*(j?1:.58),f=force*(j?1:.68)
      const push=amp*side*(j?5:3)
      const recoil=last===i&&!active
      const frames=active?[0,push]:recoil?[0,push,-push*.78,push*.43,-push*.2,0]:undefined
      return stack({...box(0,0,w*s,h*s),key:j,
        animate:breeze?{x:[a,a+f,a-f*.5,a+f*.65,a-f,a]}:undefined,
        transition:breeze?{durationMs:Math.round(2250-speed*11+i*117+j*90),repeat:"infinite",easing:"linear"}:undefined,
        children:image({...box(0,0,w*s,h*s),key:j+"-"+(last===i?fx.seq:0),
          src:"assets/p"+(1+i*2+j)+".png",fit:"stretch",
          animate:frames?{x:frames}:undefined,
          transition:frames?{durationMs:active?200:530+j*50,repeat:1,easing:"linear"}:undefined})
      })
    }
    return stack({...box(x*s,y*s,w*s,(70-y)*s),key:"plant"+i,
      onPointerDown:()=>{fx.start=fx.t;fx.long=false;hold(i)},
      onPointerUp:({cancelled})=>{fx.long=cancelled||fx.t-fx.start>.32;hold(-1);kick(fx.long?i:-1)},
      onPress:()=>shake(i),onDoublePress:()=>shake(i),children:[layer(0),layer(1)]})
  }
  function draw(c:CanvasContext,frame:CanvasFrame){
    const dt=Math.min(.08,frame.delta),t=fx.t+=dt
    if(breeze&&t>=fx.next){
      fx.next=t+.12+(1-Math.abs(breeze))*.95
      drop(Math.floor(random()*3),dir)
    }
    fx.leaves=fx.leaves.filter(p=>{
      p.age+=dt
      p.dy=Math.min(27,p.dy+56*dt)
      if(p.y<70){
        p.x+=(p.dx+Math.sin(10*p.age+p.dx)*8+breeze*(42+gust*.3*Math.sin(6*t)))*dt
        p.y=Math.min(70,p.y+p.dy*dt)
      }
      if(p.age>3.8||p.x<1||p.x>230)return false
      c.fillRect(Math.round(p.x),Math.round(p.y),p.age>3?1:2,1,p.c+(p.age>3?"73":"ff"))
      return true
    })
    if(!breeze&&falling!==(fx.leaves.length>0))setFalling(fx.leaves.length>0)
    if(bones)skeleton.forEach((plant,i)=>{
      c.beginPath()
      for(const path of plant){
        c.moveTo(path[0],path[1])
        for(let k=2;k<path.length;k+=2){
          const lean=held===i?(fx.seq%2?-5:5):breeze*5.6
          c.lineTo(path[k]+Math.round(lean*(70-path[k+1])/55),path[k+1])
        }
      }
      c.stroke("#2788ff",1)
    })
  }
  function sock(c:CanvasContext,frame:CanvasFrame){
    c.fillRect(14,3,1,16,sub);c.fillRect(12,18,5,1,sub);c.fillRect(13,2,3,2,ink)
    const power=Math.abs(breeze)
    for(let n=0;n<11;n++){
      const lift=Math.round((1-power)*n*.84+power*Math.sin(frame.time*11-n*.6))
      const x=14+dir*(2+Math.round(n*(.18+.82*power)))
      const size=n<3?5:n<7?4:3
      c.fillRect(x,4+lift,2,size,n%6<3?"#ed6349":"#ffcf94")
    }
  }
  function meter(x:number,y:number,w:number,title:string,v:number,change:(n:number)=>void){
    const update=(n:number)=>{change(clamp(n));if(title==="风速")toggle(true)}
    const bar=w-82,cut=Math.round((bar-12)*v/100)
    return stack({...box(x,y,w,32),onPress:()=>update(v>=100?0:v+10),
      onWheel:e=>update(v+(e.deltaY>0?-5:5)),
      onKeyDown:e=>update(v+(/Right|Up/.test(e.key)?5:-5)),children:[
        label(0,0,33,32,title,"text-xs font-bold",sub),
        panel({...box(39,14,bar,4,"rounded-full "+bg(track))}),
        panel({...box(39,14,cut+5,4,"rounded-full "+bg(ink))}),
        panel({...box(39+cut,10,12,12,"rounded-full "+bg(ink))}),
        label(w-37,0,37,32,String(v),"text-sm font-bold"),
        [0,20,40,60,80,100].map((n,i)=>panel({
          ...box(39+bar*i/6,0,bar/6,32),key:n,focusable:false,
          onPress:()=>update(n),onWheel:e=>update(v+(e.deltaY>0?-5:5))
        }))
      ]})
  }
  const D=Math.min(690,W-24),top=H-dock-10
  const caption=String(count).replace(/\B(?=(\d{3})+(?!\d))/g,",")
  const buttons=[
    canvas({...box(5,4,51,36),viewBox:[30,21],fps:breeze?16:0,draw:sock}),
    !narrow&&label(56,6,44,32,"天气","text-sm font-bold"),
    sw(narrow?56:105,11,weather,()=>toggle(!weather)),
    button(narrow?104:180,6,narrow?46:78,32,"微风",()=>preset(40),weather&&speed===40?ink:track,weather&&speed===40?paper:ink),
    button(narrow?154:264,6,narrow?46:78,32,"暴风",()=>preset(100),weather&&speed===100?ink:track,weather&&speed===100?paper:ink),
    button(narrow?205:365,6,narrow?36:100,32,dir>0?narrow?"→":"向右  →":narrow?"←":"←  向左",()=>turn(-dir),track),
    D>=340&&label(D-106,6,46,32,"骨架","text-sm font-bold"),
    sw(D-54,11,bones,()=>show(!bones))
  ]
  return stack({class:"rounded-3xl overflow-hidden "+bg(paper),children:[
    !tiny&&button(14,11,36,36,dark?"☀":"☾",()=>theme(!dark),card,ink,"text-xl"),
    !tiny&&label(W/2-81,10,114,38,"Pixel Play","text-xl font-bold"),
    !tiny&&text({...box(W/2+35,19,44,21,"rounded-md text-xs font-bold "+bg(dark?track:"#dfe0e5")+"text-["+sub+"]"),children:"BETA"}),
    !tiny&&button(W-(narrow?60:108),11,narrow?48:94,36,narrow?"摇动":"摇一摇",()=>{fx.long=false;shake(fx.seq%3)},ink,paper),
    !tiny&&!short&&stack({...box(W/2-86,56,172,34,"rounded-full "+bg(card)),children:[
      canvas({...box(14,8,18,18),viewBox:[9,9],draw:blossom}),
      label(33,1,133,32,"已摇动 "+caption+" 次","text-sm font-bold")
    ]}),
    stack({...box(X,Y,232*s,80*s),children:[
      image({...box(0,0,232*s,80*s),src:"assets/p0.png",fit:"stretch"}),
      tree(0),tree(1),tree(2),
      canvas({viewBox:[232,80],fps:breeze||held>=0||falling||fx.leaves.length?24:0,draw})
    ]}),
    !tiny&&stack({...box((W-D)/2,top,D,dock,"rounded-2xl "+bg(card)),children:[
      stack({...box(0,short?4:5,D,44),children:buttons}),
      !short&&meter(12,56,D/2-22,"风速",speed,wind),
      !short&&meter(D/2+10,56,D/2-22,"阵风",gust,gusts)
    ]})
  ]})
})

