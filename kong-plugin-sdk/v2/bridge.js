// The JS tree lives inside a single QuickJS context. Rust separately validates
// every scene before replacing its last good frame.
import { drawing } from "./canvas.js"
import { validateTheme } from "./theme.js"
import fields from "../schema/fields.json"
import { exportState } from "./storage.js"
import actions from "../schema/actions.json"

let snapshot = {}, granted = 0, dependencies = 0, collecting = false
let root, serial = 0, failure, hovered = [], focused
const modified = new Set(), removed = new Set()
const nodes = new Map()
let theme={}
const defaults=Object.freeze(typeof __KONG_SETTINGS__==='undefined'?{}:__KONG_SETTINGS__)
let settings=defaults
let sideEffects=false,actionSerial=0
const actionQueue=[],actionPromises=new Map()
const bit = id => 1 << (id - 1)
function action(spec) {
  const rejected=(code,message)=>Promise.reject(Object.assign(Error(message),{code}))
  if(!sideEffects)return rejected("INVALID_CONTEXT","Host actions require an input handler")
  if(!(granted&bit(spec.id)))return rejected("PERMISSION_DENIED","Missing "+spec.permission)
  if(actionPromises.size>=8)return rejected("RESOURCE_LIMIT","Too many pending host actions")
  return new Promise((resolve,reject)=>{
    const id=++actionSerial
    actionPromises.set(id,{resolve,reject})
    actionQueue.push({id,name:spec.wire})
  })
}
function read({group, id}, status,wire=group) {
  if (collecting) dependencies |= bit(id)
  else if (!root) throw Error("Read kong properties inside the widget function")
  const allowed = (granted & bit(id)) !== 0
  const value = allowed ? snapshot[wire] : undefined
  if (!status) return value ?? null
  return !allowed ? "denied" : value === undefined ? "loading" : value === null ? "unavailable" : "ready"
}
let viewport, frameRate=0, sampleRead=false, sampleTime=0, nowMs=0
const providers = Object.fromEntries(fields.map(field => {
  const descriptors={
    [field.name]:{get:()=>read(field,false)},
    status:{get:()=>read(field,true)}
  }
  for(const property of field.properties??[])descriptors[property.name]={get:()=>read(field,false,property.wire)}
  for(const spec of actions.filter(a=>a.group===field.group))descriptors[spec.name]={value:()=>action(spec)}
  return [field.group,Object.freeze(Object.defineProperties({},descriptors))]
}))
export const kong = Object.freeze({
  ...providers,
  get settings(){return settings},
  get sampleTime() { if(collecting)sampleRead=true; return sampleTime },
  get viewport() {
    if (!viewport) throw Error("Read kong.viewport inside the widget function")
    return viewport
  }
})

function hover(target) {
  const path = []
  for (let node = target; node; node = node.parent) path.unshift(node)
  let common = 0
  while (common < path.length && path[common] === hovered[common]) common++
  for (let i = hovered.length - 1; i >= common; --i) {
    const node = hovered[i]
    if (nodes.has(node.id)) node.handlers.onMouseLeave?.()
  }
  for (const node of path.slice(common)) node.handlers.onMouseEnter?.()
  hovered = path
}

function changeFocus(id) {
  const next = nodes.get(id)
  if (next === focused) return
  if (focused && nodes.has(focused.id)) focused.handlers.onBlur?.()
  focused = next
  focused?.handlers.onFocus?.()
}

export function input({event, data, allowed, target, width, height, key, delta, focus, time, sampleTime:stamp,actionResults=[],theme:nextTheme,settings:nextSettings}) {
  if(nextSettings)settings=Object.freeze({...defaults,...nextSettings})
  if(nextTheme){
    const next=validateTheme(nextTheme)
    for(const n of nodes.values()){
      const uses=(key,prop)=>theme[key]!==next[key]&&n.props[prop]==null
      if((n===root&&(uses("background","background")||uses("radius","radius")))||
         (n.type==="text"&&(uses("foreground","textColor")||uses("fontScale","fontScale")))||
         (n.gauge&&uses("accent","textColor")))modified.add(n.id)
    }
    theme=next
  }
  if (viewport?.width !== width || viewport?.height !== height)
    viewport = Object.freeze({width, height})
  nowMs=time??0
  const clockChanged=stamp!==undefined && stamp!==sampleTime
  if(stamp!==undefined)sampleTime=stamp
  if (event === "frame") for (const node of nodes.values()) {
    if (node.type !== "canvas" || !node.handlers.fps) continue
    // The host already paces the fastest canvas. A second millisecond gate
    // would discard the 6 ms intervals in a 144 Hz stream.
    if (node.handlers.fps === frameRate || node.nextFrame === undefined ||
        nowMs + 1 >= node.nextFrame || nowMs < node.lastTime) modified.add(node.id)
  }
  const dirty = (sampleRead && clockChanged) || fields.some(f => (dependencies & bit(f.id)) &&
    ([f.group,...(f.properties??[]).map(p=>p.wire)].some(wire=>snapshot[wire]!==data[wire]) || ((granted ^ allowed) & bit(f.id))))
  snapshot = data
  granted = allowed
  for(const result of actionResults){
    const promise=actionPromises.get(result.id)
    if(!promise)continue
    actionPromises.delete(result.id)
    if(result.ok)promise.resolve()
    else promise.reject(Object.assign(Error(result.message??result.code),{code:result.code}))
  }
  const node = target ? nodes.get(target) : root
  sideEffects=["press","click","pointerdown","pointerup","key"].includes(event)
  try {
  if (event === "resume") changeFocus(0)
  else if (focus != null) changeFocus(focus)
  if (event === "wheel") node?.handlers.onWheel?.({deltaY:delta})
  if (event === "key" && node === focused) node?.handlers.onKeyDown?.({key})
  if (event === "click") node?.handlers.onDoublePress?.()
  if (event === "press") node?.handlers.onPress?.()
  if (event === "pointerdown") node?.handlers.onPointerDown?.()
  if (event === "pointerup" || event === "pointercancel") node?.handlers.onPointerUp?.({cancelled:event==="pointercancel"})
  if (event === "enter" && node) hover(node)
  if (event === "leave" || event === "resume") hover(null)
  }finally{sideEffects=false}
  return !!nextSettings || dirty || event === "resize" || event === "resume"
}
function color(value) {
  if (!value) return undefined
  if (!/^#[a-f0-9]{6}(ff)?$/i.test(value)) throw Error("Expected opaque RGB")
  return value.slice(0, 7)
}
function gradient(value) {
  if (!value) return undefined
  const wire = JSON.parse(value), g = wire.layers?.[0]
  if (wire.v !== 1 || wire.layers.length !== 1 || g?.kind !== "linear" || g.spread !== "pad" ||
      !["srgb", "srgb_linear"].includes(g.interpolation))
    throw Error("Kong supports one non-repeating linear gradient with srgb or srgb-linear interpolation")
  if (g.stops.length < 2 || g.stops.length > 8)
    throw Error("Linear gradients require 2–8 stops")
  return {start:g.start, end:g.end, stops:g.stops, linear:g.interpolation === "srgb_linear"}
}
function gpuLayer({source,fallbackImage,uniforms={},transitions={},fps=60,input}) {
  const pointer=input?.pointer??false
  const name=s=>typeof s==="string" && /^[a-z][a-z0-9_-]{0,47}$/.test(s)
  const valid=(values,test)=>values && typeof values==="object" && !Array.isArray(values) &&
    Object.keys(values).length<=16 && Object.entries(values).every(([k,v])=>name(k)&&test(v))
  if(!name(source)||typeof fallbackImage!=="string"||!fallbackImage.startsWith("assets/")||
     !valid(uniforms,v=>Number.isFinite(v)&&Math.abs(v)<=1e6)||
     !valid(transitions,v=>Number.isInteger(v?.durationMs)&&v.durationMs>=0&&v.durationMs<=10000)||
     !Number.isInteger(fps)||fps<0||fps>60||typeof pointer!=="boolean")throw Error("Invalid GPU scene")
  return {source,fallbackImage,uniforms,transitions,fps,pointer}
}
function particleLayer(p) {
  const {preset,fallbackImage,count,seed=2412,snowCount=0,rotationSpeed=.094,yaw=0,tilt=.062,
    burstId=0,paused=false,dragRotate=false,bloom={intensity:1}}=p
  if(preset!=="winterTree.v1" || typeof fallbackImage!=="string" || !fallbackImage.startsWith("assets/") ||
     ![count,seed,snowCount,burstId].every(n=>Number.isInteger(n)&&n>=0&&n<=4294967295) ||
     !count || count+snowCount>65536 || typeof paused!=="boolean" || typeof dragRotate!=="boolean" ||
     ![rotationSpeed,yaw,tilt,bloom?.intensity].every(Number.isFinite) || Math.abs(rotationSpeed)>10 ||
     Math.abs(yaw)>65536 || Math.abs(tilt)>1.57 || bloom.intensity<0 || bloom.intensity>3 || (bloom.levels??4)!==4)
    throw Error("Invalid particle layer or particle budget exceeded")
  return {preset,fallbackImage,count,seed,snowCount,rotationSpeed,yaw,tilt,burstId,paused,dragRotate,intensity:bloom.intensity}
}
function serialize(node) {
  const {type, props: p, gauge, children, text, handlers} = node
  if(gauge&&handlers.bind===undefined&&handlers.value===undefined)throw Error("Gauge requires value or bind")
  if(handlers.bind!==undefined){
    if(!["cpu","memory","gpu"].includes(handlers.bind)||!["text","ring","bar"].includes(type)||handlers.value!==undefined||text)
      throw Error("bind requires an empty text or gauge without value")
  }
  const spring=handlers.transition?.type==="spring"
  if(spring&&node!==root)throw Error("Spring scale requires a root panel")
  const result = {
    grid: type === "grid" ? {columns:handlers.columns, rows:handlers.rows ?? []} : undefined,
    cell: ["columnStart","rowStart","columnSpan","rowSpan"].some(key => handlers[key] !== undefined)
      ? {columnStart:handlers.columnStart,rowStart:handlers.rowStart,columnSpan:handlers.columnSpan,rowSpan:handlers.rowSpan} : undefined,
    gpuScene: type === "gpuScene" ? gpuLayer(handlers) : undefined,
    particles: type === "particles" ? particleLayer(handlers) : undefined,
    drawing: type === "canvas" ? drawing(handlers.draw,handlers.viewBox,{time:nowMs/1000,delta:node.lastTime===undefined?0:Math.max(0,nowMs-node.lastTime)/1000}) : undefined,
    image: type === "image" ? {src:handlers.src,fit:handlers.fit ?? "cover",opacity:handlers.opacity ?? 1} : undefined,
    type: type === "panel" ? "box" : type, gap: p.gap, padding: p.padding,
    bind:handlers.bind,
    radius: p.radius??(node===root?theme.radius:undefined),
    background: color(p.background??(node===root&&!p.backgroundGradient?theme.background:undefined)),
    color: color(p.textColor??(type==="text"?theme.foreground:gauge?theme.accent:undefined)),
    grow: p.grow >= 0 ? p.grow : undefined,
    clip:p.overflowHidden, scrollY:handlers.scrollY, noShrink:p.shrink === 0 || undefined,
    position:handlers.position, left:handlers.left, top:handlers.top, right:handlers.right, bottom:handlers.bottom,
    zIndex:handlers.zIndex, gradient:gradient(p.backgroundGradient),
    transform:handlers.transform,clipPath:handlers.clipPath,
    animation:spring?undefined:handlers.animate,
    timing:spring?undefined:handlers.transition,
    width: p.width >= 0 ? p.width : undefined, height: p.height >= 0 ? p.height : undefined
  }
  if (handlers.position !== undefined && !["relative", "absolute"].includes(handlers.position))
    throw Error("position must be relative or absolute")
  for (const edge of ["left", "top", "right", "bottom"])
    if (handlers[edge] !== undefined && (!Number.isFinite(handlers[edge]) || Math.abs(handlers[edge]) > 4096))
      throw Error(edge + " must be between -4096 and 4096 DIP")
  if (handlers.zIndex !== undefined && (!Number.isInteger(handlers.zIndex) || Math.abs(handlers.zIndex) > 1024))
    throw Error("zIndex must be an integer between -1024 and 1024")
  if (handlers.scrollY !== undefined && (!Number.isFinite(handlers.scrollY) || handlers.scrollY<0 || handlers.scrollY>65536))
    throw Error("scrollY must be between 0 and 65536 DIP")
  if (type === "text") {
    result.text = text
    result.size = Math.round((p.fontScale ?? theme.fontScale ?? 1) * 14)
    const wrap = !!(handlers.wrap || p.lineClamp)
    if (p.lineClamp > 8) throw Error("line-clamp supports 1–8 lines")
    if (p.truncate && wrap) throw Error("Use line-clamp-N for wrapped text instead of truncate")
    if (p.textAlign || p.fontWeight || p.truncate || handlers.fit || wrap)
      result.typography = {align:p.textAlign, weight:p.fontWeight, truncate:p.truncate,
        fit:handlers.fit, wrap, clamp:p.lineClamp}
  }
  if (gauge) Object.assign(result, gauge)
  if(handlers.bind){delete result.value;result.text="—"}
  if (type === "canvas") {
    const interval=1000/handlers.fps
    if (!handlers.fps) node.nextFrame=undefined
    else if (handlers.fps !== node.rate || node.nextFrame === undefined || nowMs < node.lastTime)
      node.nextFrame=nowMs+interval
    else if (nowMs+1 >= node.nextFrame)
      node.nextFrame+=Math.max(1,Math.floor((nowMs-node.nextFrame)/interval)+1)*interval
    node.rate=handlers.fps
    node.lastTime=nowMs
  }
  node.sent = true
  return [node.id, result, children.map(child => child.id), node.events]
}
export function output() {
  if (failure) {
    globalThis.console?.error(failure)
    throw Error(failure)
  }
  if (!root) throw Error("Expected export default widget(...)")
  const {animate, transition} = root.handlers
  const scale = transition?.type==="spring" && animate ? {target: animate.scale, stiffness: transition?.stiffness ?? 280, damping: transition?.damping ?? 24} : undefined
  collecting=true
  const patch = modified.size || removed.size ? {
    root: root.id, put: Array.from(modified, id => serialize(nodes.get(id))), remove: [...removed]
  } : null
  collecting=false
  modified.clear()
  removed.clear()
  frameRate=Math.max(0,...[...nodes.values()].filter(n=>n.type==="canvas").map(n=>n.handlers.fps??0))
  if(!Number.isInteger(frameRate)||frameRate<0||frameRate>144)throw Error("Canvas fps must be an integer between 0 and 144")
  let bindings=0
  for(const node of nodes.values())if(node.handlers.bind)bindings|=bit(fields.find(f=>f.group===node.handlers.bind).id)
  return {dependencies, ...(bindings?{bindings}:{}), clock:sampleRead, frameRate, scale, patch, storage:exportState(),actions:actionQueue.splice(0)}
}
const typography = new Set(["textAlign","fontWeight","truncate","lineClamp"])
const supported = new Set(["gap","padding","radius","background","backgroundGradient","textColor","fontScale","width","height","grow","shrink","overflowHidden"])
export const native = {
  captureMode: false,
  onCanvasResize() {}, onEvent() {},
  log(message) { failure = message },
  reportError(scope, details) { failure = scope + ": " + details },
  beginBatch() { collecting = true; dependencies = 0; sampleRead=false },
  endBatch() { collecting = false },
  abortBatch() { collecting = false },
  createNode(type) {
    if (!["panel","row","column","stack","grid","image","canvas","particles","gpuScene","text","bar","ring"].includes(type)) throw Error("Unsupported node: " + type)
    if (nodes.size >= 128) throw Error("Node budget exceeded")
    nodes.set(++serial, {id:serial, type, props:{}, handlers:{}, events:0, text:"", children:[]})
    modified.add(serial)
    return serial
  },
  setProp(id, key, value) {
    if (key === "lineHeight") return
    if (["source","imageFit","imageTile"].includes(key) && nodes.get(id).type === "image") return
    const node = nodes.get(id)
    if (!supported.has(key) && !(node.type === "text" && typography.has(key)))
      throw Error("Unsupported style on " + node.type + ": " + key)
    node.props[key] = value
    modified.add(id)
  },
  kongProps(id, props) {
    const node = nodes.get(id)
    const focusable = props.focusable ?? !!(props.onPress || props.onKeyDown || props.onFocus || props.onBlur)
    const events = (props.onPress || (node.type==="particles" && props.dragRotate) ? 1 : 0) | (props.onDoublePress ? 2 : 0)
      | (props.onMouseEnter || props.onMouseLeave ? 4 : 0)
      | (props.onWheel ? 8 : 0) | (focusable ? 16 : 0) | (props.onKeyDown ? 32 : 0)
      | (props.onPointerDown ? 64 : 0) | (props.onPointerUp ? 128 : 0)
    if (props.bind!==node.handlers.bind || events !== node.events || !!props.animate !== !!node.handlers.animate ||
        props.scrollY !== node.handlers.scrollY || props.fit !== node.handlers.fit || props.wrap !== node.handlers.wrap ||
        ["position","left","top","right","bottom","zIndex","columnStart","rowStart","columnSpan","rowSpan","src","opacity"].some(key => props[key] !== node.handlers[key]) ||
        ["columns","rows","transform","clipPath","animate","transition"].some(key => JSON.stringify(props[key]) !== JSON.stringify(node.handlers[key]))) modified.add(id)
    if(node.type === "particles" || node.type === "gpuScene") modified.add(id)
    if(node.type === "canvas"){
      if(props.fps!==undefined&&(!Number.isInteger(props.fps)||props.fps<0||props.fps>144))throw Error("Canvas fps must be an integer between 0 and 144")
      modified.add(id)
    }
    node.events = events
    node.handlers = props
    if (node.type === "bar" || node.type === "ring") {
      const gauge = {id:props.id, value:props.value, size:props.thickness,
        durationMs:props.durationMs, easing:props.easing, text:props.value == null ? "—" : Math.round(props.value) + "%"}
      if (JSON.stringify(node.gauge) !== JSON.stringify(gauge)) modified.add(id)
      node.gauge = gauge
    }
  },
  setText(id, value) { nodes.get(id).text = value; modified.add(id) },
  setRoot(id) { root = nodes.get(id); modified.add(id) },
  appendChild(parent, id) {
    const node = nodes.get(id)
    node.parent = nodes.get(parent)
    node.parent.children.push(node)
    modified.add(parent)
  },
  insertBefore(parent, id, before) {
    const children = nodes.get(parent).children, node = nodes.get(id)
    children.splice(children.indexOf(node), 1)
    children.splice(before ? children.indexOf(nodes.get(before)) : children.length, 0, node)
    modified.add(parent)
  },
  removeNode(id) {
    const node = nodes.get(id)
    if (node.parent) node.parent.children = node.parent.children.filter(child => child !== node)
    if (node.parent) modified.add(node.parent.id)
    modified.delete(id)
    if (node.sent) removed.add(id)
    if (node === focused) focused = undefined
    nodes.delete(id)
  }
}
