// The JS tree lives inside a single QuickJS context. Rust separately validates
// every scene before replacing its last good frame.
import { drawing } from "./canvas.js"
import { validateTheme } from "./theme.js"
import fields from "../schema/fields.json"
import { exportState } from "./storage.js"
import actions from "../schema/actions.json"

let snapshot = {},
  granted = 0,
  dependencies = 0,
  collecting = false
let root,
  serial = 0,
  failure,
  hovered = [],
  focused
const modified = new Set(),
  removed = new Set()
const nodes = new Map()
let theme = {}
const defaults = Object.freeze(typeof __KONG_SETTINGS__ === "undefined" ? {} : __KONG_SETTINGS__)
let settings = defaults
let sideEffects = false,
  actionSerial = 0
const actionQueue = [],
  actionPromises = new Map()
const bit = (id) => 1 << (id - 1)
function action(spec) {
  const rejected = (code, message) => Promise.reject(Object.assign(Error(message), { code }))
  if (!sideEffects) return rejected("INVALID_CONTEXT", "Host actions require an input handler")
  if (!(granted & bit(spec.id))) return rejected("PERMISSION_DENIED", "Missing " + spec.permission)
  if (actionPromises.size >= 8) return rejected("RESOURCE_LIMIT", "Too many pending host actions")
  return new Promise((resolve, reject) => {
    const id = ++actionSerial
    actionPromises.set(id, { resolve, reject })
    actionQueue.push({ id, name: spec.wire })
  })
}
function read({ group, id }, status, wire = group) {
  if (collecting) dependencies |= bit(id)
  else if (!root) throw Error("Read kong properties inside the widget function")
  const allowed = (granted & bit(id)) !== 0
  const value = allowed ? snapshot[wire] : undefined
  if (!status) return value ?? null
  return !allowed
    ? "denied"
    : value === undefined
      ? "loading"
      : value === null
        ? "unavailable"
        : "ready"
}
let viewport,
  frameRate = 0,
  sampleRead = false,
  sampleTime = 0,
  nowMs = 0
let circleExpanded = true,
  circleSummary
export function setCircleSummary(summary) {
  circleSummary = summary
}
let gameRate = 0,
  defaultRate = 30,
  gameCallbacks = [],
  gameHookCursor = 0,
  hitRegions = [],
  nextTone = null
let game = { x: 0, y: 0, keys: 0, down: false, inside: false, focused: false, direction: 0 }
const keyBits = {
  KeyA: 0,
  KeyD: 1,
  KeyW: 2,
  KeyS: 3,
  ArrowLeft: 4,
  ArrowRight: 5,
  ArrowUp: 6,
  ArrowDown: 7,
  Space: 8,
  Enter: 9,
  KeyR: 10,
  KeyP: 11,
}
export const useKeyboard = () => keyboard,
  usePointer = () => pointer
const emptyEdges = () => ({
  pressed: 0,
  released: 0,
  clicked: false,
  lifted: false,
  cancelled: false,
  dx: 0,
  dy: 0,
  wheel: 0,
})
let edges = emptyEdges()
const keyIn = (bits, code) => Number.isInteger(keyBits[code]) && !!(bits & (1 << keyBits[code]))
const keyboard = Object.freeze({
  down: (code) => keyIn(game.keys, code),
  pressed: (code) => keyIn(edges.pressed, code),
  released: (code) => keyIn(edges.released, code),
})
const pointer = Object.freeze({
  get x() {
    return game.x
  },
  get y() {
    return game.y
  },
  get inside() {
    return game.inside
  },
  get down() {
    return game.down
  },
  get focused() {
    return game.focused
  },
  get dx() {
    return edges.dx
  },
  get dy() {
    return edges.dy
  },
  get wheel() {
    return edges.wheel
  },
  get pressed() {
    return edges.clicked
  },
  get released() {
    return edges.lifted
  },
  get cancelled() {
    return edges.cancelled
  },
})
function validRate(rate) {
  if (!Number.isInteger(rate) || rate < 1 || rate > 60) throw Error("Game rate must be 1–60 Hz")
  return rate
}
export function setGameRate(rate) {
  defaultRate = validRate(rate)
}
export function useGameLoop(callback, rate = defaultRate) {
  if (typeof callback !== "function") throw Error("Expected a game callback")
  gameRate = Math.max(gameRate, validRate(rate))
  const slot = gameHookCursor++,
    previous = gameCallbacks[slot]
  if (previous?.rate === rate) previous.callback = callback
  else
    gameCallbacks[slot] = { callback, rate, last: nowMs, credit: 0, tick: 0, pending: emptyEdges() }
}
function advanceGame(event, incoming, extra, work) {
  const old = game
  if (Array.isArray(incoming) && incoming.length === 7) {
    const [x, y, keys, down, inside, focused, direction] = incoming
    game = { x, y, keys: focused ? keys : 0, down: focused && down, inside, focused, direction }
  }
  const [pressed, released, clicked, lifted, cancelled, wheel] = extra ?? []
  const area =
    work && game.direction
      ? Object.freeze({ x: work[0], y: work[1], width: work[2], height: work[3] })
      : null
  for (const loop of gameCallbacks) {
    if (event === "resume" || old.focused !== game.focused || nowMs < loop.last) {
      loop.credit = 0
      loop.last = nowMs
      loop.pending = emptyEdges()
      loop.pending.cancelled = old.focused && !game.focused
    }
    const e = loop.pending
    if (game.focused && event !== "resume") {
      // Host edges bridge short taps between samples. Legacy fixtures supply held state only.
      const legacy = extra == null && event === "frame"
      e.pressed |= pressed ?? (legacy ? game.keys & ~old.keys : 0)
      e.released |= released ?? (legacy ? old.keys & ~game.keys : 0)
      e.clicked ||= clicked ?? (legacy && game.down && !old.down)
      e.lifted ||= lifted ?? (legacy && !game.down && old.down)
      e.wheel += (wheel ?? 0) / 120
      if (old.focused && old.inside) {
        e.dx += game.x - old.x
        e.dy += game.y - old.y
      }
    }
    if (cancelled) {
      e.cancelled = true
      e.clicked = e.lifted = false
    }
    if (event !== "frame") continue
    loop.credit = Math.min(5000, loop.credit + (nowMs - loop.last) * loop.rate)
    loop.last = nowMs
    while (loop.credit >= 1000) {
      loop.credit -= 1000
      edges = loop.pending
      loop.pending = emptyEdges()
      try {
        loop.callback({
          time: ++loop.tick / loop.rate,
          dt: 1 / loop.rate,
          keys: keyboard,
          pointer,
          direction: game.direction,
          workArea: area,
        })
      } finally {
        edges = emptyEdges()
      }
    }
  }
}
export function setHitRegions(value) {
  if (
    !Array.isArray(value) ||
    value.length > 24 ||
    value.some(
      (r) =>
        ![r.x, r.y, r.width, r.height].every((v) => Number.isFinite(v) && Math.abs(v) <= 8192) ||
        r.width <= 0 ||
        r.height <= 0,
    )
  )
    throw Error("Expected up to 24 finite hit regions")
  hitRegions = value.map((r) => [r.x, r.y, r.width, r.height])
}
export function playTone(frequency, durationMs = 100, volume = 45) {
  if (
    !Number.isInteger(frequency) ||
    frequency < 80 ||
    frequency > 4000 ||
    !Number.isInteger(durationMs) ||
    durationMs < 10 ||
    durationMs > 400 ||
    !Number.isInteger(volume) ||
    volume < 0 ||
    volume > 100
  )
    throw Error("Invalid bounded tone")
  nextTone = [frequency, durationMs, volume]
}
const providers = Object.fromEntries(
  fields.map((field) => {
    const descriptors = {
      [field.name]: { get: () => read(field, false) },
      status: { get: () => read(field, true) },
    }
    for (const property of field.properties ?? [])
      descriptors[property.name] = { get: () => read(field, false, property.wire) }
    for (const spec of actions.filter((a) => a.group === field.group))
      descriptors[spec.name] = { value: () => action(spec) }
    return [field.group, Object.freeze(Object.defineProperties({}, descriptors))]
  }),
)
export const kong = Object.freeze({
  ...providers,
  get circleExpanded() {
    return circleExpanded
  },
  get settings() {
    return settings
  },
  get sampleTime() {
    if (collecting) sampleRead = true
    return sampleTime
  },
  get viewport() {
    if (!viewport) throw Error("Read kong.viewport inside the widget function")
    return viewport
  },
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

export function input({
  event,
  data,
  game: incomingGame,
  gameEdges,
  gameWork,
  allowed,
  target,
  width,
  height,
  key,
  delta,
  focus,
  time,
  sampleTime: stamp,
  actionResults = [],
  theme: nextTheme,
  settings: nextSettings,
  circleExpanded: nextCircleExpanded = true,
}) {
  if (nextSettings) settings = Object.freeze({ ...defaults, ...nextSettings })
  if (nextTheme) {
    const next = validateTheme(nextTheme)
    for (const n of nodes.values()) {
      const uses = (key, prop) => theme[key] !== next[key] && n.props[prop] == null
      if (
        (n === root && (uses("background", "background") || uses("radius", "radius"))) ||
        (n.type === "text" &&
          (uses("foreground", "textColor") || uses("fontScale", "fontScale"))) ||
        (n.gauge && uses("accent", "textColor"))
      )
        modified.add(n.id)
    }
    theme = next
  }
  if (viewport?.width !== width || viewport?.height !== height)
    viewport = Object.freeze({ width, height })
  circleExpanded = nextCircleExpanded
  nowMs = time ?? 0
  advanceGame(event, incomingGame, gameEdges, gameWork)
  const clockChanged = stamp !== undefined && stamp !== sampleTime
  if (stamp !== undefined) sampleTime = stamp
  if (event === "frame")
    for (const node of nodes.values()) {
      if (node.type !== "canvas" || !node.handlers.fps) continue
      // The host already paces the fastest canvas. A second millisecond gate
      // would discard the 6 ms intervals in a 144 Hz stream.
      if (
        node.handlers.fps === frameRate ||
        node.nextFrame === undefined ||
        nowMs + 1 >= node.nextFrame ||
        nowMs < node.lastTime
      )
        modified.add(node.id)
    }
  const dirty =
    (sampleRead && clockChanged) ||
    fields.some(
      (f) =>
        dependencies & bit(f.id) &&
        ([f.group, ...(f.properties ?? []).map((p) => p.wire)].some(
          (wire) => snapshot[wire] !== data[wire],
        ) ||
          (granted ^ allowed) & bit(f.id)),
    )
  snapshot = data
  granted = allowed
  for (const result of actionResults) {
    const promise = actionPromises.get(result.id)
    if (!promise) continue
    actionPromises.delete(result.id)
    if (result.ok) promise.resolve()
    else promise.reject(Object.assign(Error(result.message ?? result.code), { code: result.code }))
  }
  const node = target ? nodes.get(target) : root
  sideEffects = ["press", "click", "pointerdown", "pointerup", "key"].includes(event)
  try {
    if (event === "resume") changeFocus(0)
    else if (focus != null) changeFocus(focus)
    if (event === "wheel") node?.handlers.onWheel?.({ deltaY: delta })
    if (event === "key" && node === focused) node?.handlers.onKeyDown?.({ key })
    if (event === "click") node?.handlers.onDoublePress?.()
    if (event === "press") node?.handlers.onPress?.()
    if (event === "pointerdown") node?.handlers.onPointerDown?.()
    if (event === "pointerup" || event === "pointercancel")
      node?.handlers.onPointerUp?.({ cancelled: event === "pointercancel" })
    if (event === "enter" && node) hover(node)
    if (event === "leave" || event === "resume") hover(null)
  } finally {
    sideEffects = false
  }
  return !!nextSettings || dirty || event === "resize" || event === "resume"
}
function color(value) {
  if (!value) return undefined
  if (!/^#[a-f0-9]{6}(ff)?$/i.test(value)) throw Error("Expected opaque RGB")
  return value.slice(0, 7)
}
function gradient(value) {
  if (!value) return undefined
  const wire = JSON.parse(value),
    g = wire.layers?.[0]
  if (
    wire.v !== 1 ||
    wire.layers.length !== 1 ||
    g?.kind !== "linear" ||
    g.spread !== "pad" ||
    !["srgb", "srgb_linear"].includes(g.interpolation)
  )
    throw Error(
      "Kong supports one non-repeating linear gradient with srgb or srgb-linear interpolation",
    )
  if (g.stops.length < 2 || g.stops.length > 8) throw Error("Linear gradients require 2–8 stops")
  return { start: g.start, end: g.end, stops: g.stops, linear: g.interpolation === "srgb_linear" }
}
function gpuLayer({ source, fallbackImage, uniforms = {}, transitions = {}, fps = 60, input }) {
  const pointer = input?.pointer ?? false
  const name = (s) => typeof s === "string" && /^[a-z][a-z0-9_-]{0,47}$/.test(s)
  const valid = (values, test) =>
    values &&
    typeof values === "object" &&
    !Array.isArray(values) &&
    Object.keys(values).length <= 256 &&
    Object.entries(values).every(([k, v]) => name(k) && test(v))
  if (
    !name(source) ||
    typeof fallbackImage !== "string" ||
    !fallbackImage.startsWith("assets/") ||
    !valid(uniforms, (v) => Number.isFinite(v) && Math.abs(v) <= 1e6) ||
    !valid(
      transitions,
      (v) => Number.isInteger(v?.durationMs) && v.durationMs >= 0 && v.durationMs <= 10000,
    ) ||
    !Number.isInteger(fps) ||
    fps < 0 ||
    fps > 60 ||
    typeof pointer !== "boolean"
  )
    throw Error("Invalid GPU scene")
  return { source, fallbackImage, uniforms, transitions, fps, pointer }
}
function particleLayer(p) {
  const {
    preset,
    fallbackImage,
    count,
    seed = 2412,
    snowCount = 0,
    rotationSpeed = 0.094,
    yaw = 0,
    tilt = 0.062,
    burstId = 0,
    paused = false,
    dragRotate = false,
    bloom = { intensity: 1 },
  } = p
  if (
    preset !== "winterTree.v1" ||
    typeof fallbackImage !== "string" ||
    !fallbackImage.startsWith("assets/") ||
    ![count, seed, snowCount, burstId].every(
      (n) => Number.isInteger(n) && n >= 0 && n <= 4294967295,
    ) ||
    !count ||
    count + snowCount > 65536 ||
    typeof paused !== "boolean" ||
    typeof dragRotate !== "boolean" ||
    ![rotationSpeed, yaw, tilt, bloom?.intensity].every(Number.isFinite) ||
    Math.abs(rotationSpeed) > 10 ||
    Math.abs(yaw) > 65536 ||
    Math.abs(tilt) > 1.57 ||
    bloom.intensity < 0 ||
    bloom.intensity > 3 ||
    (bloom.levels ?? 4) !== 4
  )
    throw Error("Invalid particle layer or particle budget exceeded")
  return {
    preset,
    fallbackImage,
    count,
    seed,
    snowCount,
    rotationSpeed,
    yaw,
    tilt,
    burstId,
    paused,
    dragRotate,
    intensity: bloom.intensity,
  }
}
function webLayer(p) {
  const source = p.source,
    fallbackImage = p.fallbackImage,
    fps = p.fps ?? 60
  const input = p.input ?? {},
    uniforms = p.uniforms ?? {}
  const dragHeight = input.dragHeight === undefined ? 0 : input.dragHeight
  const validString = (value) => {
    let bytes = 0
    for (const ch of value) {
      const code = ch.codePointAt(0)
      if (code >= 0xd800 && code <= 0xdfff) return false
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
      if (bytes > 4096) return false
    }
    return true
  }
  if (
    typeof source !== "string" ||
    !/^web\/[a-z0-9_./-]+\.html$/.test(source) ||
    source.includes("..") ||
    typeof fallbackImage !== "string" ||
    !fallbackImage.startsWith("assets/") ||
    !Number.isInteger(fps) ||
    fps < 0 ||
    fps > 60 ||
    typeof input !== "object" ||
    input === null ||
    Object.keys(input).some((k) => !["pointer", "wheel", "dragHeight"].includes(k)) ||
    !Number.isInteger(dragHeight) ||
    dragHeight < 0 ||
    dragHeight > 96 ||
    Object.entries(input).some(([k, v]) => k !== "dragHeight" && typeof v !== "boolean") ||
    typeof uniforms !== "object" ||
    uniforms === null ||
    Array.isArray(uniforms) ||
    Object.keys(uniforms).length > 32 ||
    Object.entries(uniforms).some(
      ([k, v]) =>
        !/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(k) ||
        !(
          (typeof v === "string" && validString(v)) ||
          typeof v === "boolean" ||
          (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e9)
        ),
    )
  )
    throw Error("Invalid WebGL scene descriptor")
  return {
    source,
    fallbackImage,
    fps,
    input: {
      pointer: !!input.pointer,
      wheel: !!input.wheel,
      ...(dragHeight ? { dragHeight } : {}),
    },
    uniforms,
  }
}
function serialize(node) {
  const { type, props: p, gauge, children, text, handlers } = node
  if (gauge && handlers.bind === undefined && handlers.value === undefined)
    throw Error("Gauge requires value or bind")
  if (handlers.bind !== undefined) {
    if (
      !["cpu", "memory", "gpu"].includes(handlers.bind) ||
      !["text", "ring", "bar"].includes(type) ||
      handlers.value !== undefined ||
      text
    )
      throw Error("bind requires an empty text or gauge without value")
  }
  const spring = handlers.transition?.type === "spring"
  if (spring && node !== root) throw Error("Spring scale requires a root panel")
  const result = {
    grid: type === "grid" ? { columns: handlers.columns, rows: handlers.rows ?? [] } : undefined,
    cell: ["columnStart", "rowStart", "columnSpan", "rowSpan"].some(
      (key) => handlers[key] !== undefined,
    )
      ? {
          columnStart: handlers.columnStart,
          rowStart: handlers.rowStart,
          columnSpan: handlers.columnSpan,
          rowSpan: handlers.rowSpan,
        }
      : undefined,
    gpuScene: type === "gpuScene" ? gpuLayer(handlers) : undefined,
    webScene: type === "webScene" ? webLayer(handlers) : undefined,
    particles: type === "particles" ? particleLayer(handlers) : undefined,
    drawing:
      type === "canvas"
        ? drawing(handlers.draw, handlers.viewBox, {
            time: nowMs / 1000,
            delta: node.lastTime === undefined ? 0 : Math.max(0, nowMs - node.lastTime) / 1000,
          })
        : undefined,
    image:
      type === "image"
        ? { src: handlers.src, fit: handlers.fit ?? "cover", opacity: handlers.opacity ?? 1 }
        : undefined,
    type: type === "panel" ? "box" : type,
    gap: p.gap,
    padding: p.padding,
    bind: handlers.bind,
    radius: p.radius ?? (node === root ? theme.radius : undefined),
    background: color(
      p.background ?? (node === root && !p.backgroundGradient ? theme.background : undefined),
    ),
    color: color(
      p.textColor ?? (type === "text" ? theme.foreground : gauge ? theme.accent : undefined),
    ),
    grow: p.grow >= 0 ? p.grow : undefined,
    clip: p.overflowHidden,
    scrollY: handlers.scrollY,
    noShrink: p.shrink === 0 || undefined,
    position: handlers.position,
    left: handlers.left,
    top: handlers.top,
    right: handlers.right,
    bottom: handlers.bottom,
    zIndex: handlers.zIndex,
    gradient: gradient(p.backgroundGradient),
    transform: handlers.transform,
    clipPath: handlers.clipPath,
    animation: spring ? undefined : handlers.animate,
    timing: spring ? undefined : handlers.transition,
    width: p.width >= 0 ? p.width : undefined,
    height: p.height >= 0 ? p.height : undefined,
  }
  if (handlers.position !== undefined && !["relative", "absolute"].includes(handlers.position))
    throw Error("position must be relative or absolute")
  for (const edge of ["left", "top", "right", "bottom"])
    if (
      handlers[edge] !== undefined &&
      (!Number.isFinite(handlers[edge]) || Math.abs(handlers[edge]) > 4096)
    )
      throw Error(edge + " must be between -4096 and 4096 DIP")
  if (
    handlers.zIndex !== undefined &&
    (!Number.isInteger(handlers.zIndex) || Math.abs(handlers.zIndex) > 1024)
  )
    throw Error("zIndex must be an integer between -1024 and 1024")
  if (
    handlers.scrollY !== undefined &&
    (!Number.isFinite(handlers.scrollY) || handlers.scrollY < 0 || handlers.scrollY > 65536)
  )
    throw Error("scrollY must be between 0 and 65536 DIP")
  if (type === "text") {
    result.text = text
    result.size = Math.round((p.fontScale ?? theme.fontScale ?? 1) * 14)
    const wrap = !!(handlers.wrap || p.lineClamp)
    if (p.lineClamp > 8) throw Error("line-clamp supports 1–8 lines")
    if (p.truncate && wrap) throw Error("Use line-clamp-N for wrapped text instead of truncate")
    if (p.textAlign || p.fontWeight || p.truncate || handlers.fit || wrap)
      result.typography = {
        align: p.textAlign,
        weight: p.fontWeight,
        truncate: p.truncate,
        fit: handlers.fit,
        wrap,
        clamp: p.lineClamp,
      }
  }
  if (gauge) Object.assign(result, gauge)
  if (handlers.bind) {
    delete result.value
    result.text = "—"
  }
  if (type === "canvas") {
    const interval = 1000 / handlers.fps
    if (!handlers.fps) node.nextFrame = undefined
    else if (handlers.fps !== node.rate || node.nextFrame === undefined || nowMs < node.lastTime)
      node.nextFrame = nowMs + interval
    else if (nowMs + 1 >= node.nextFrame)
      node.nextFrame += Math.max(1, Math.floor((nowMs - node.nextFrame) / interval) + 1) * interval
    node.rate = handlers.fps
    node.lastTime = nowMs
  }
  node.sent = true
  return [node.id, result, children.map((child) => child.id), node.events]
}
export function output() {
  if (failure) {
    globalThis.console?.error(failure)
    throw Error(failure)
  }
  if (!root) throw Error("Expected export default widget(...)")
  const { animate, transition } = root.handlers
  const scale =
    transition?.type === "spring" && animate
      ? {
          target: animate.scale,
          stiffness: transition?.stiffness ?? 280,
          damping: transition?.damping ?? 24,
        }
      : undefined
  collecting = true
  const patch =
    modified.size || removed.size
      ? {
          root: root.id,
          put: Array.from(modified, (id) => serialize(nodes.get(id))),
          remove: [...removed],
        }
      : null
  collecting = false
  modified.clear()
  removed.clear()
  const tone = nextTone
  nextTone = null
  frameRate = Math.max(
    0,
    ...[...nodes.values()].filter((n) => n.type === "canvas").map((n) => n.handlers.fps ?? 0),
  )
  if (!Number.isInteger(frameRate) || frameRate < 0 || frameRate > 144)
    throw Error("Canvas fps must be an integer between 0 and 144")
  let bindings = 0
  for (const node of nodes.values())
    if (node.handlers.bind) bindings |= bit(fields.find((f) => f.group === node.handlers.bind).id)
  return {
    dependencies,
    ...(circleSummary ? { circle: circleSummary } : {}),
    ...(bindings ? { bindings } : {}),
    clock: sampleRead,
    frameRate: Math.max(frameRate, gameRate),
    ...(gameRate ? { gameRate } : {}),
    ...(hitRegions.length ? { regions: hitRegions } : {}),
    ...(tone ? { tone } : {}),
    scale,
    patch,
    storage: exportState(),
    actions: actionQueue.splice(0),
  }
}
const typography = new Set(["textAlign", "fontWeight", "truncate", "lineClamp"])
const supported = new Set([
  "gap",
  "padding",
  "radius",
  "background",
  "backgroundGradient",
  "textColor",
  "fontScale",
  "width",
  "height",
  "grow",
  "shrink",
  "overflowHidden",
])
export const native = {
  captureMode: false,
  onCanvasResize() {},
  onEvent() {},
  log(message) {
    failure = message
  },
  reportError(scope, details) {
    failure = scope + ": " + details
  },
  beginBatch() {
    collecting = true
    dependencies = 0
    sampleRead = false
    gameHookCursor = 0
    gameRate = 0
    hitRegions = []
  },
  endBatch() {
    collecting = false
    gameCallbacks.length = gameHookCursor
  },
  abortBatch() {
    collecting = false
  },
  createNode(type) {
    if (
      ![
        "panel",
        "row",
        "column",
        "stack",
        "grid",
        "image",
        "canvas",
        "particles",
        "gpuScene",
        "webScene",
        "text",
        "bar",
        "ring",
      ].includes(type)
    )
      throw Error("Unsupported node: " + type)
    if (nodes.size >= 128) throw Error("Node budget exceeded")
    nodes.set(++serial, {
      id: serial,
      type,
      props: {},
      handlers: {},
      events: 0,
      text: "",
      children: [],
    })
    modified.add(serial)
    return serial
  },
  setProp(id, key, value) {
    if (key === "lineHeight") return
    if (["source", "imageFit", "imageTile"].includes(key) && nodes.get(id).type === "image") return
    const node = nodes.get(id)
    if (!supported.has(key) && !(node.type === "text" && typography.has(key)))
      throw Error("Unsupported style on " + node.type + ": " + key)
    node.props[key] = value
    modified.add(id)
  },
  kongProps(id, props) {
    const node = nodes.get(id)
    const focusable =
      props.focusable ?? !!(props.onPress || props.onKeyDown || props.onFocus || props.onBlur)
    const events =
      (props.onPress || (node.type === "particles" && props.dragRotate) ? 1 : 0) |
      (props.onDoublePress ? 2 : 0) |
      (props.onMouseEnter || props.onMouseLeave ? 4 : 0) |
      (props.onWheel ? 8 : 0) |
      (focusable ? 16 : 0) |
      (props.onKeyDown ? 32 : 0) |
      (props.onPointerDown ? 64 : 0) |
      (props.onPointerUp ? 128 : 0)
    if (
      props.bind !== node.handlers.bind ||
      events !== node.events ||
      !!props.animate !== !!node.handlers.animate ||
      props.scrollY !== node.handlers.scrollY ||
      props.fit !== node.handlers.fit ||
      props.wrap !== node.handlers.wrap ||
      [
        "position",
        "left",
        "top",
        "right",
        "bottom",
        "zIndex",
        "columnStart",
        "rowStart",
        "columnSpan",
        "rowSpan",
        "src",
        "opacity",
      ].some((key) => props[key] !== node.handlers[key]) ||
      ["columns", "rows", "transform", "clipPath", "animate", "transition"].some(
        (key) => JSON.stringify(props[key]) !== JSON.stringify(node.handlers[key]),
      )
    )
      modified.add(id)
    if (node.type === "particles" || node.type === "gpuScene" || node.type === "webScene")
      modified.add(id)
    if (node.type === "canvas") {
      if (
        props.fps !== undefined &&
        (!Number.isInteger(props.fps) || props.fps < 0 || props.fps > 144)
      )
        throw Error("Canvas fps must be an integer between 0 and 144")
      modified.add(id)
    }
    node.events = events
    node.handlers = props
    if (node.type === "bar" || node.type === "ring") {
      const gauge = {
        id: props.id,
        value: props.value,
        size: props.thickness,
        durationMs: props.durationMs,
        easing: props.easing,
        text: props.value == null ? "—" : Math.round(props.value) + "%",
      }
      if (JSON.stringify(node.gauge) !== JSON.stringify(gauge)) modified.add(id)
      node.gauge = gauge
    }
  },
  setText(id, value) {
    nodes.get(id).text = value
    modified.add(id)
  },
  setRoot(id) {
    root = nodes.get(id)
    modified.add(id)
  },
  appendChild(parent, id) {
    const node = nodes.get(id)
    node.parent = nodes.get(parent)
    node.parent.children.push(node)
    modified.add(parent)
  },
  insertBefore(parent, id, before) {
    const children = nodes.get(parent).children,
      node = nodes.get(id)
    children.splice(children.indexOf(node), 1)
    children.splice(before ? children.indexOf(nodes.get(before)) : children.length, 0, node)
    modified.add(parent)
  },
  removeNode(id) {
    const node = nodes.get(id)
    if (node.parent) node.parent.children = node.parent.children.filter((child) => child !== node)
    if (node.parent) modified.add(node.parent.id)
    modified.delete(id)
    if (node.sent) removed.add(id)
    if (node === focused) focused = undefined
    nodes.delete(id)
  },
}
