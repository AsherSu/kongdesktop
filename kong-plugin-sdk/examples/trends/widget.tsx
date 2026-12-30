import { widget, kong, useState, useRef } from "@kong/widget"
import type { CanvasContext } from "@kong/widget"

export default widget({ size: [400, 300] }, () => {
  const [selected, setSelected] = useState(0)
  const values = [kong.cpu.usage, kong.memory.usage, kong.gpu.usage]
  const labels = ["CPU", "MEMORY", "GPU"]
  const colors = ["#70D9BE", "#E5B88A", "#9BA8EE"]
  const history = useRef<{ time: number; values: (number | null)[] }[]>([])
  const time = kong.sampleTime
  if (history.current.length === 0 || history.current[history.current.length - 1].time !== time) {
    history.current.push({ time, values })
    while (history.current.length > 120 || history.current[0].time < time - 60000)
      history.current.shift()
  }
  function graph(ctx: CanvasContext) {
    for (let i = 1; i < 5; i++) {
      ctx.beginPath()
      ctx.moveTo(0, i * 24)
      ctx.lineTo(340, i * 24)
      ctx.stroke("#FFFFFF14", 1)
    }
    const data = history.current
    let segment = false
    ctx.beginPath()
    data.forEach((sample, i) => {
      const value = sample.values[selected]
      if (value === null) {
        segment = false
        return
      }
      const x = (340 * (sample.time - Math.max(0, time - 60000))) / 60000,
        y = 116 - value * 1.08
      if (segment) ctx.lineTo(x, y)
      else {
        ctx.moveTo(x, y)
        segment = true
      }
    })
    ctx.stroke(colors[selected], 2)
    const latest = data[data.length - 1]?.values[selected]
    if (latest !== null && latest !== undefined)
      ctx.fillCircle(
        (340 * (time - Math.max(0, time - 60000))) / 60000,
        116 - latest * 1.08,
        3,
        colors[selected],
      )
  }
  if (kong.viewport.width < 240 || kong.viewport.height < 200)
    return (
      <panel
        class="p-2 gap-1 rounded-xl bg-[#14222C] overflow-hidden"
        onPress={() => setSelected((i) => (i + 1) % 3)}
      >
        <text class="h-5 shrink-0 text-xs">
          {labels[selected]} {values[selected] === null ? "—" : Math.round(values[selected]!) + "%"}
        </text>
        <canvas viewBox={[340, 120]} draw={graph} />
      </panel>
    )
  return (
    <panel class="p-4 gap-3 rounded-2xl bg-[#14222C] overflow-hidden">
      <row class="h-7 shrink-0">
        <text class="text-left text-lg font-bold">趋势实验室</text>
        <text class="w-20 text-right text-xs text-[#99B3C1]">LIVE DATA</text>
      </row>
      <grid columns={["1fr", "1fr", "1fr"]} rows={[56]} class="h-14 shrink-0 gap-2">
        {labels.map((label, i) => (
          <column
            key={label}
            class={"p-1 rounded-lg " + (selected === i ? "bg-[#294553]" : "bg-[#1D333F]")}
            onPress={() => setSelected(i)}
          >
            <text class="text-xs">{label}</text>
            <text class="font-bold">{values[i] === null ? "—" : Math.round(values[i]!) + "%"}</text>
          </column>
        ))}
      </grid>
      <canvas viewBox={[340, 120]} draw={graph} />
      <text class="h-5 shrink-0 text-left text-xs text-[#99B3C1] truncate">
        最近一分钟 · 缺样保留断线
      </text>
    </panel>
  )
})
