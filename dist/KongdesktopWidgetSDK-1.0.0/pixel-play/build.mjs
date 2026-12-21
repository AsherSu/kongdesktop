// Dependency-free, offline build for this extracted SDK. Run from the SDK root.
import {readFileSync as read,writeFileSync as write,mkdirSync,existsSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {crc32,deflateSync} from 'node:zlib'
import {runInNewContext} from 'node:vm'
import {integrity,verifyIntegrity} from '../v2/integrity.mjs'
import {orchard} from './art.mjs'
const dir='pixel-play/', str=f=>read(f,'utf8'), json=f=>JSON.parse(str(f))
const put=(name,data)=>write(dir+name,data)
function uint(n){let b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function chunk(type,b){let body=Buffer.concat([Buffer.from(type),b]);return Buffer.concat([uint(b.length),body,uint(crc32(body))])}
function png(w,h,rgba){
  const rows=Buffer.alloc(h*(1+4*w))
  for(let y=0;y<h;y++)rgba.copy(rows,1+y*(1+4*w),y*4*w,(y+1)*4*w)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([uint(w),uint(h),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))])
}
const art=orchard(), assets={}
mkdirSync(dir+'assets',{recursive:true})
function render(layers,x0,y0,width,height,s){
  const w=width*s,h=height*s,b=Buffer.alloc(w*h*4)
  for(const layer of layers)for(const [k,hex] of layer){
    let x=k%232-x0,y=Math.floor(k/232)-y0
    if(x<0||x>=width||y<0||y>=height)throw Error('outside sprite '+x+','+y)
    const rgb=parseInt(hex.slice(1).padEnd(8,'f'),16)
    for(let j=0;j<s;j++)for(let i=0;i<s;i++)b.writeUInt32BE(rgb,((y*s+j)*w+x*s+i)*4)
  }
  return png(w,h,b)
}
for(let i=0;i<7;i++){
  const name='assets/p'+i+'.png'
  const bytes=render([art[i]],...[[0,0,232,80],[6,4,69,50],[6,4,69,50],[76,30,65,41],[76,30,65,41],[141,3,86,51],[141,3,86,51]][i],3)
  put(name,bytes)
  assets[name]=bytes.toString('base64')
}
put('trees.png',render(art,0,0,232,80,4))
if(existsSync(dir+'page.html')){
  put('index.html',str(dir+'page.html').replace('/*art*/',orchard.toString()))
}
if(!existsSync(dir+'widget.tsx'))process.exit()
const source=str(dir+'widget.tsx'),manifest=json(dir+'manifest.json')
const contract=json('schema/contract.json')
if(!manifest.requires.every(f=>contract.features.includes(f))||Buffer.byteLength(source)>32768)throw Error('SDK budget')
const modules=[
  ['colors','vendor/weaver/tailwind-colors.js','tailwindColors'],
  ['grad','vendor/weaver/gradients.js','serializeBackground','const {tailwindColors}=colors'],
  ['classes','vendor/weaver/class-compiler.ts','classUsesGradientBackground,compileClass','const {tailwindColors}=colors,{serializeBackground}=grad'],
  ['icons','vendor/weaver/icon-class.ts','iconClass'],
  ['paint','v2/canvas.js','drawing'],
  ['themeMod','v2/theme.js','validateTheme'],
  ['store','v2/storage.js','configureState,restoreState,readState,writeState,exportState'],
  ['bridge','v2/bridge.js','native,input,output,kong','const {drawing}=paint,{validateTheme}=themeMod,{exportState}=store,fields='+JSON.stringify(json('schema/fields.json'))+',actions='+JSON.stringify(json('schema/actions.json'))],
  ['runtime','vendor/weaver/reconciler.ts','widget,flushHostFrame,useState,useRef,jsx','const {native}=bridge,{classUsesGradientBackground,compileClass}=classes,{serializeBackground}=grad,{iconClass}=icons'],
  ['sdk','v2/index.js','widget,usePersistentState','const {widget:mount,flushHostFrame,useState}=runtime,{input,output}=bridge,{configureState,restoreState,readState,writeState}=store']
]
function strip(code){
  return stripTypeScriptTypes(code,{mode:'transform'}).replace(/^import .*$/gm,'').replace(/export\s*\{[^}]*\}[^;\n]*;?/g,'').replace(/\bexport /g,'')
}
let script='const widget=(()=>{\n'
for(const [id,file,names,imports=''] of modules){
  script+='const '+id+'=(()=>{'+imports+';\n'+strip(str(file))+'\nreturn {'+names+'}})();\n'
}
const body=source.replace(/<(\w+) \{\.\.\.(\w+)\}\s*\/>/g,'jsx("$1",$2)').replace('export default widget(','const result=widget(')
script+='return (()=>{const {kong}=bridge,{jsx,useState,useRef}=runtime,{widget,usePersistentState}=sdk;\n'+strip(body)+';return result'+'\n})()})()'
const pack={manifest,source,assets,size:JSON.parse(source.match(/size:\s*(\[\d+,\s*\d+\])/)[1]),script,
  license:str('vendor/weaver/README.md')+'\n'+str('vendor/weaver/LICENSE')}
pack.integrity=integrity(pack)
verifyIntegrity(pack)
const instance=runInNewContext(script+'\nwidget',{console})
const frame=instance.render({event:'mount',width:pack.size[0],height:pack.size[1],data:{},allowed:0})
console.log('nodes',frame.patch.put.length,'patch',JSON.stringify(frame.patch).length,'bytes',Buffer.byteLength(JSON.stringify(pack)))
put('PixelPlay.kong',JSON.stringify(pack))


import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
function native(tool,args,input){
  const r=spawnSync(resolve(tool+'.exe'),args,{input,windowsHide:true,encoding:'utf8',timeout:12000})
  if(r.status!==0)throw Error(r.stderr||r.error||tool+' failed: '+r.status+' '+r.stdout.slice(-300))
  return r.stdout
}
const target=resolve(dir+'PixelPlay.kong')
native('KongPluginPreview',[target,'--verify'])
function shot(name,w=768,h=468,dpi=96,...args){
  const bmp=resolve(dir+'capture.bmp')
  const labels=JSON.parse(native('KongPluginPreview',[target,'--layout',w,h,dpi,...args,bmp].map(String)))
  const bytes=read(bmp),width=bytes.readUInt32LE(18),height=-bytes.readInt32LE(22),rgba=bytes.subarray(bytes.readUInt32LE(10))
  for(let n=0;n<rgba.length;n+=4){let r=rgba[n];rgba[n]=rgba[n+2];rgba[n+2]=r;rgba[n+3]=255}
  put(name+'.png',png(width,height,rgba))
  console.log(name,labels.filter(l=>l.trimmed).map(l=>l.text),labels.map(l=>l.text).join('/'))
}
shot('preview')
shot('narrow',390,400)
shot('storm',768,468,96,'--at',700,'--press',341,375)
shot('shake',768,468,96,'--press',150,200)



shot('meter',768,468,96,'--press',298,427)
shot('bones',768,468,96,'--press',693,376)
shot('dark',768,468,96,'--press',35,28)
if(process.argv.includes('--test')){
 const {mkdirSync,unlinkSync}=await import('node:fs')
 mkdirSync(dir+'checks',{recursive:true})
 const frames=['mount','update','update','enter','leave','click'].map(event=>({event,width:768,height:468,data:{}}))
 const replies=native('KongPluginHost',[],[{hello:1,apiVersion:2,allowed:0},pack,...frames].map(x=>JSON.stringify(x)).join('\n')+'\n').trim().split('\n').map(x=>JSON.parse(x))
 if(!manifest.requires.every(k=>replies[0].features.includes(k))||!replies[1][1]?.length)throw Error('Missing host capabilities or frame')
 console.log('KongPluginHost events',replies.length-1)
 for(let [w,h] of [[768,468],[390,400],[240,240],[80,80]])for(let dpi of [96,144,192])for(let bg of ['12141a','fafafa']){
  shot('checks/'+w+'-'+dpi+'-'+bg,w,h,dpi,'--background',bg)
 }
 unlinkSync(dir+'capture.bmp')
}


