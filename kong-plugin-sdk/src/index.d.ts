import type { Kong } from "./fields"
declare global {
  /** Local, bounded output in Plugin Center → Diagnostics → Internal logs. */
  interface Console {
    log(...values: unknown[]): void
    info(...values: unknown[]): void
    debug(...values: unknown[]): void
    warn(...values: unknown[]): void
    error(...values: unknown[]): void
  }
  var console: Console
}
export const kong: Kong & {
  /** Monotonic milliseconds attached to the latest data sample. */
  readonly sampleTime: number
  readonly settings: Readonly<Record<string, string | boolean | number>>
  /** Current widget client area in device-independent pixels, before animation. */
  readonly viewport: { readonly width: number; readonly height: number }
  readonly circleExpanded: boolean
}
export type HostActionError = Error & {
  code: "PERMISSION_DENIED" | "INVALID_CONTEXT" | "RESOURCE_LIMIT" | "NO_SESSION" | "PREVIEW_ONLY"
}
export type UsageBinding = "cpu" | "memory" | "gpu"
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue }
export interface StateConfig {
  version: number
  migrate?: (
    previous: { [key: string]: JsonValue },
    fromVersion: number,
  ) => { [key: string]: JsonValue }
}
export function widget(
  config: {
    size: [number, number]
    state?: StateConfig
    game?: { hz?: number; mode?: "focused"; space?: "local" | "roam" }
    material?: { type: "glass" | "none"; fallback: string }
  },
  component: () => JSX.Element,
): { render: unknown }
export interface CircleSummary {
  value: string
  hint: string
  state: "idle" | "active" | "warning" | "error" | "unknown"
  badge?: number
  progress?: number
  visible?: boolean
  detail?: { template: "metrics"; title: string; metrics: { label: string; value: string }[] }
}
/** Native summary and an independent detail component in one script instance. */
export function circle(
  config: { size: [number, number]; summary: () => CircleSummary; state?: StateConfig },
  component: () => JSX.Element,
): { render: unknown }
/** Per-instance JSON state, persisted only after a valid scene commit. */
export function usePersistentState(
  key: string,
  initial: number | (() => number),
): [number, (value: number | ((old: number) => number)) => void]
export function usePersistentState(
  key: string,
  initial: string | (() => string),
): [string, (value: string | ((old: string) => string)) => void]
export function usePersistentState(
  key: string,
  initial: boolean | (() => boolean),
): [boolean, (value: boolean | ((old: boolean) => boolean)) => void]
export function usePersistentState<T extends JsonValue>(
  key: string,
  initial: T | (() => T),
): [T, (value: T | ((old: T) => T)) => void]
export function useState<T>(initial: T | (() => T)): [T, (value: T | ((old: T) => T)) => void]
export function useRef<T>(initial: T): { current: T }
export interface GameFrame {
  readonly direction: -1 | 0 | 1
  readonly time: number
  readonly dt: number
  readonly workArea: Readonly<GameRect> | null
  readonly keys: {
    down(code: string): boolean
    pressed(code: string): boolean
    released(code: string): boolean
  }
  readonly pointer: {
    x: number
    y: number
    inside: boolean
    down: boolean
    focused: boolean
    pressed: boolean
    released: boolean
    cancelled: boolean
    dx: number
    dy: number
    wheel: number
  }
}
export function useGameLoop(callback: (frame: GameFrame) => void, rate?: number): void
export function useKeyboard(): GameFrame["keys"]
export function usePointer(): GameFrame["pointer"]
export function setHitRegions(
  regions: readonly { x: number; y: number; width: number; height: number }[],
): void
export function playTone(frequency: number, durationMs?: number, volume?: number): void
export function Sprite(props: {
  frames: readonly string[]
  fps?: number
  playing?: boolean
  alt?: string
  class?: string
  fit?: "cover" | "contain" | "stretch"
}): JSX.Element

type Child = JSX.Element | string | number | null | undefined | false | Child[]
export type NavigationKey =
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End"
  | "PageUp"
  | "PageDown"
type PointerEvents = {
  onPointerDown?: () => void
  onPointerUp?: (event: { cancelled: boolean }) => void
  focusable?: boolean
  onFocus?: () => void
  onBlur?: () => void
  onKeyDown?: (event: { key: NavigationKey }) => void
  /** Positive values scroll down. Measured in device-independent pixels. */
  onWheel?: (event: { deltaY: number }) => void
  onPress?: () => void
  onDoublePress?: () => void
  onMouseEnter?: () => void
  onMouseLeave?: () => void
}
type Cell = {
  columnStart?: number
  rowStart?: number
  columnSpan?: number
  rowSpan?: number
}
export type GridTrack = number | "auto" | `${number}fr`
export type Transform = {
  x?: number
  y?: number
  scale?: number
  scaleX?: number
  scaleY?: number
  rotate?: number
  opacity?: number
}
export type Animation = { [P in keyof Transform]?: number | number[] }
export type Transition = {
  durationMs?: number
  repeat?: number | "infinite"
  alternate?: boolean
  easing?: "linear" | "easeOutCubic" | "easeInOutQuad"
}
type Visual = {
  transform?: Transform
  /** 3–32 normalized vertices in convex order. Applies to this subtree. */
  clipPath?: [number, number][]
  animate?: Animation
  transition?: Transition | { type: "spring"; stiffness?: number; damping?: number }
}
type Container = PointerEvents &
  Cell &
  Visual & {
    key?: string | number
    class?: string
    children?: Child
    /** Relative by default. Absolute nodes are removed from Flex flow. */
    position?: "relative" | "absolute"
    left?: number
    top?: number
    right?: number
    bottom?: number
    /** Orders sibling subtrees. Equal values retain source order. */
    zIndex?: number
  }

export type LinearGradient = {
  type: "linear"
  start?: [number, number]
  end?: [number, number]
  stops: { offset: number; color: string }[]
  interpolation?: "srgb" | "srgb-linear"
}
type Layout = Container & { scrollY?: number; background?: LinearGradient }
type GaugeData = { value: number | null; bind?: never } | { bind: UsageBinding; value?: never }
type Gauge = PointerEvents &
  Cell &
  Visual & {
    position?: "relative" | "absolute"
    left?: number
    top?: number
    right?: number
    bottom?: number
    zIndex?: number
    key?: string | number
    class?: string
    id: string
    durationMs?: number
    thickness?: number
    easing?: "linear" | "easeOutCubic" | "easeInOutQuad"
  }
export interface CanvasFrame {
  readonly time: number
  readonly delta: number
}
export interface CanvasContext {
  readonly width: number
  readonly height: number
  beginPath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void
  bezierCurveTo(cx1: number, cy1: number, cx2: number, cy2: number, x: number, y: number): void
  closePath(): void
  fill(paint: string | LinearGradient): void
  stroke(paint: string | LinearGradient, width?: number): void
  fillRect(
    x: number,
    y: number,
    width: number,
    height: number,
    paint: string | LinearGradient,
  ): void
  fillCircle(x: number, y: number, radius: number, paint: string | LinearGradient): void
  save(): void
  restore(): void
  translate(x: number, y: number): void
  rotate(radians: number): void
  scale(x: number, y?: number): void
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void
  clip(): void
}
export namespace JSX {
  interface Element {
    readonly __weaverElement: true
  }
  interface ElementChildrenAttribute {
    children: unknown
  }
  interface IntrinsicElements {
    panel: Layout
    column: Layout
    row: Layout
    stack: Layout
    /** One GPU layer per widget. On software targets the supplied local PNG is drawn instead. */
    gpuScene: Omit<Container, "children"> & {
      source: string
      fallbackImage: string
      uniforms?: Record<string, number>
      transitions?: Record<string, { durationMs: number }>
      fps?: number
      input?: { pointer?: boolean }
    }
    /** WebView2-backed WebGL surface. The packaged entry must live under web/. */
    webScene: Omit<Container, "children"> & {
      source: string
      fallbackImage: string
      fps?: number
      /** dragHeight reserves a top strip for moving unlocked widgets, in DIP (0–96). */
      input?: { pointer?: boolean; wheel?: boolean; dragHeight?: number }
      uniforms?: Record<string, number | string | boolean>
    }
    particles: Omit<Container, "children"> & {
      preset: "winterTree.v1"
      fallbackImage: string
      count: number
      seed?: number
      snowCount?: number
      rotationSpeed?: number
      yaw?: number
      tilt?: number
      burstId?: number
      paused?: boolean
      dragRotate?: boolean
      bloom?: { intensity: number; levels?: 4 }
    }
    canvas: Omit<Container, "children"> & {
      viewBox: [number, number]
      fps?: number
      draw: (ctx: CanvasContext, frame: CanvasFrame) => void
    }
    grid: Layout & { columns: GridTrack[]; rows?: GridTrack[] }
    image: Omit<Container, "children"> & {
      /** Canonical path inside this package's assets directory. */
      src: string
      fit?: "cover" | "contain" | "stretch"
      opacity?: number
    }
    text: Container & {
      bind?: UsageBinding
      /** Use measured content as the Flex basis. */
      fit?: boolean
      /** Measure multiple lines at the available width. Implies fit. */
      wrap?: boolean
    }
    ring: Gauge & GaugeData
    bar: Gauge & GaugeData
  }
}
export type GameRect = { x: number; y: number; width: number; height: number }
export function overlaps(a: GameRect, b: GameRect): boolean
export function stepBody<T extends GameRect & { vx: number; vy: number }>(
  body: T,
  dt: number,
  bounds: GameRect,
  gravity?: number,
  bounce?: number,
): T
export function createBehavior(
  initial: string,
  transitions: Record<string, Record<string, string>>,
): { readonly state: string; send(event: string): string }
export type EntityValues = Record<
  "px" | "py" | "pz" | "rx" | "ry" | "rz" | "scale" | "red" | "green" | "blue" | "opacity",
  number
>
export interface SceneEntity {
  readonly values: Readonly<EntityValues>
  readonly clips: readonly string[]
  readonly playing: boolean
  readonly time: number
  set(patch: Partial<EntityValues>): void
  play(name: string, options?: { fade?: number; speed?: number; loop?: boolean }): void
  pause(paused?: boolean): void
  speed(rate: number): void
  seek(seconds: number): void
  stop(): void
}
export interface SceneController {
  readonly ids: readonly string[]
  readonly camera: Record<
    "x" | "y" | "z" | "yaw" | "pitch" | "distance" | "fov" | "ortho",
    number
  > & { orthographic: boolean }
  readonly light: Record<"x" | "y" | "z" | "ambient" | "intensity", number>
  readonly props: { source: string; uniforms: Record<string, number> }
  entity(id: string): SceneEntity
  step(dt: number): void
  pick(
    x: number,
    y: number,
    width: number,
    height: number,
  ): { id: string; part: string; depth: number } | null
}
export function createScene(source?: string): SceneController
export function useScene(source?: string): SceneController
export type Vec2 = [number, number]
export type Vec3 = [number, number, number]
export interface PhysicsWorld<V extends Vec2 | Vec3> {
  add(
    spec: {
      position: V
      mass?: number
      sensor?: boolean
      friction?: number
      restitution?: number
    } & ({ shape: "box"; size: V } | { shape: V extends Vec2 ? "circle" : "sphere"; size: number }),
  ): number
  remove(id: number): void
  read(id: number): {
    position: V
    velocity: V
    rotation: V extends Vec2 ? number : [number, number, number, number]
  }
  impulse(id: number, v: V): void
  velocity(id: number, v: V): void
  distance(a: number, b: number, length: number): () => void
  ray(from: V, to: V): number | null
  step(dt: number): Array<{ type: "begin" | "end"; a: number; b: number }>
}
export function createPhysics2D(gravity?: Vec2): PhysicsWorld<Vec2>
export function createPhysics3D(gravity?: Vec3): PhysicsWorld<Vec3>
export function seededRandom(seed: number): () => number
