/** Ambient types for the Kongdesktop 1.x authoring API. */
interface Console {
  log(...values: unknown[]): void
  info(...values: unknown[]): void
  debug(...values: unknown[]): void
  warn(...values: unknown[]): void
  error(...values: unknown[]): void
}
declare var console: Console
type Metric = "cpu" | "memory" | "gpu"
type EventName = "mount" | "resize" | "click" | "update" | "resume"
interface WidgetInput {
  readonly width: number
  readonly height: number
  readonly event: EventName
  readonly data: Partial<Record<Metric, number | null>>
}
interface Widget {
  /** true skips render on sample updates and only updates bound leaves. */
  bindingsOnly?: boolean
  render(input: WidgetInput): WidgetNode
}
interface Layout {
  width?: number
  height?: number
  padding?: number
  gap?: number
  radius?: number
  background?: string
}
interface Container extends Layout { children: WidgetNode[] }
interface Label extends Layout {
  bind?: Metric
  text?: string
  color?: string
  size?: number
}
interface Gauge extends Label {
  id: string
  value?: number | null
  durationMs?: number
  easing?: "linear" | "easeOutCubic" | "easeInOutQuad"
}
type WidgetNode = (Container & { type: "row" | "column" | "box" })
  | (Label & { type: "text" }) | (Gauge & { type: "ring" | "bar" })
declare function Row(props: Container): WidgetNode
declare function Column(props: Container): WidgetNode
declare function Box(props: Container): WidgetNode
declare function Text(props: Label): WidgetNode
declare function Ring(props: Gauge): WidgetNode
declare function Bar(props: Gauge): WidgetNode
