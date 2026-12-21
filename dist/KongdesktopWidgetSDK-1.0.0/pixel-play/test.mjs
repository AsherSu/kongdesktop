// Replay browser interactions without accessing a browser profile or the network.
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
const dir='pixel-play/'
const html=readFileSync(dir+'index.html','utf8')
const elements={},storage=new Map()
const context={clearRect(){},fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}}
for(const [,key] of html.matchAll(/ id="(\w+)"/g))elements[key]={
  value:key==='speed'?40:45,checked:false,style:{},setAttribute(){},getContext:()=>context,
  setPointerCapture(){},getBoundingClientRect:()=>({width:232,height:80,left:0,top:0})
}
const sandbox={document:{getElementById:key=>elements[key]},innerWidth:390,innerHeight:844,
  addEventListener(){},requestAnimationFrame(){},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}}
const js=html.split('<script>')[1].split('</script>')[0]
const app=runInNewContext(js+'\n;({trees,frame,particles,scene,get count(){return count}})',sandbox)
let time=0
function frames(n){for(let i=0;i<n;i++)app.frame(time+=16)}
const shifts=()=>app.trees.map(t=>{const b=t.list.reduce((a,b)=>a.y<b.y?a:b);return Math.round((b.X-b.x)*100)/100})
const e={clientX:36,clientY:27,button:0,pointerId:1}
frames(1)
assert.equal(elements.scene.style.width,'232px')
app.scene.onpointerdown(e);app.scene.onpointerup(e);frames(5)
assert.equal(app.count,88634)
assert.equal(storage.get('pixel-play.shakes'),'88634')
assert.ok(app.particles.length>0)
frames(410)
assert.equal(app.particles.length,0)
app.scene.onpointerdown(e);app.scene.onpointermove({...e,clientX:52});frames(35)
console.log('Drag',shifts())
assert.ok(shifts()[0]>5)
app.scene.onpointerup(e);frames(150)
assert.equal(app.count,88634)
assert.ok(Math.abs(shifts()[0])<.1)
elements.storm.onclick();frames(160)
console.log('Storm right',shifts())
assert.ok(shifts().every(v=>v>=3.5&&v<10))
elements.left.onclick();frames(150)
console.log('Storm left',shifts())
assert.ok(shifts().every(v=>v<-3&&v>-10))
elements.back.onclick();frames(300)
assert.ok(shifts().every(v=>Math.abs(v)<.1))
console.log('HTML interaction checks passed')
const pack=JSON.parse(readFileSync(dir+'PixelPlay.kong','utf8'))
const widget=runInNewContext(pack.script+'\nwidget',{console})
const send=(event,target,time)=>widget.render({event,target,time,width:768,height:468,data:{},allowed:0})
let mount=send('mount',0,0)
const id=mount.patch.put.find(a=>a[3]&64)[0]
send('pointerdown',id,20);send('pointerup',id,60)
const clicked=send('press',id,61)
assert.equal(clicked.storage.data.shakes,88634)
assert.equal(clicked.frameRate,24)
for(let n=1;n<110;n++)mount=send('frame',0,61+n*44)
assert.equal(mount.frameRate,0)
send('pointerdown',id,5100)
for(let n=1;n<=12;n++)send('frame',0,5100+n*44)
send('pointerup',id,5650)
assert.equal(send('press',id,5651).storage.data.shakes,88634)
console.log('Kong click, idle and hold passed')
