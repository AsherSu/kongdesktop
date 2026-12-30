import { kong, widget, useState } from "@kong/widget"

const metrics = [
  ["cpu", "CPU", "text-[#65E6CE]"],
  ["memory", "内存", "text-[#96B5FF]"],
  ["gpu", "GPU", "text-[#FFBA85]"],
] as const

function Meter({
  metric,
  bar,
  toggle,
}: {
  metric: (typeof metrics)[number]
  bar: boolean
  toggle: () => void
}) {
  const [over, setOver] = useState(false)
  const [id, title, color] = metric
  const { width, height } = kong.viewport
  const list = width < 176 || height < 120
  const small = width < 280 || height < 160
  const denied = kong[id].status === "denied"
  const interaction = {
    onPress: toggle,
    focusable: true,
    onMouseEnter: () => setOver(true),
    onMouseLeave: () => setOver(false),
  }
  const tint = over ? "text-white" : color
  if (list)
    return (
      <row class="grow gap-1">
        <text class="w-8 text-xs">{title}</text>
        <column class="grow" {...interaction}>
          {denied ? (
            <text class="grow text-xs">关闭</text>
          ) : bar ? (
            <bar class={`grow ${tint}`} id={id} bind={id} />
          ) : (
            <text class={`grow text-xs ${tint}`} bind={id} />
          )}
        </column>
      </row>
    )
  return (
    <column class="w-0 grow gap-1" {...interaction}>
      <text class={small ? "h-5 text-xs" : "h-6 text-sm"}>{title}</text>
      {denied ? (
        <text class="grow text-xs" wrap>
          {"读取\n已关闭"}
        </text>
      ) : bar ? (
        <column class="grow gap-1">
          <text class="grow" bind={id} />
          <bar class={`h-3 ${tint}`} id={id} bind={id} />
        </column>
      ) : (
        <ring class={`grow ${tint}`} thickness={small ? 4 : 7} id={id} bind={id} />
      )}
    </column>
  )
}

export default widget({ size: [400, 190] }, () => {
  const [bars, setBars] = useState(0)
  const [hover, setHover] = useState(false)
  const { width, height } = kong.viewport
  const list = width < 176 || height < 120
  const meters = metrics.map((metric, i) => (
    <Meter
      metric={metric}
      bar={!!(bars & (1 << i))}
      toggle={() => setBars((old) => old ^ (1 << i))}
    />
  ))
  return (
    <panel
      class={list ? "p-1" : "p-2 gap-1"}
      onDoublePress={() => setBars((old) => (old === 7 ? 0 : 7))}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {!list && <text class={hover ? "h-5 text-xs text-[#65E6CE]" : "h-5 text-xs"}>系统负载</text>}
      {list ? <column class="grow">{meters}</column> : <row class="grow gap-2">{meters}</row>}
    </panel>
  )
})
