import { kong, useState, widget } from "@kong/widget"

const metrics = [
  ["cpu", "CPU", "text-[#65E6CE]"],
  ["memory", "内存", "text-[#96B5FF]"],
  ["gpu", "GPU", "text-[#FFBA85]"]
] as const

export default widget({ size: [400, 190] }, () => {
  const [compact, setCompact] = useState(false)
  const small = kong.viewport.width < 280 || kong.viewport.height < 150
  return (
    <panel class={small ? "p-1 gap-1" : "p-3 gap-1"} onDoublePress={() => setCompact(old => !old)}>
      <row class="grow rounded-2xl bg-[#152337] p-1">
        {metrics.map(([id, name, color]) => {
          const gauge = { id, bind: id, durationMs: 480, easing: "easeOutCubic" } as const
          return (
            <column key={id} class={small ? "w-0 grow p-1" : "w-0 grow p-2 gap-1"}>
              <text class={small ? "h-4 text-xs" : "h-6 text-sm"}>{name}</text>
              {compact
                ? <column class="grow">
                    <text bind={id} class={small ? "grow text-sm" : "grow text-xl"} />
                    <bar {...gauge} class={`h-3 ${color}`} thickness={7} />
                  </column>
                : <ring {...gauge} class={`grow ${color}`} thickness={small ? 4 : 7} />}
            </column>
          )
        })}
      </row>
      <text class="h-4 text-xs">{compact ? "双击切换圆环" : "双击切换条形图"}</text>
    </panel>
  )
})
