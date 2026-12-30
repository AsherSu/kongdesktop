import { widget, kong, useState } from "@kong/widget"

export default widget(
  { size: [300, 220], material: { type: "none", fallback: "#00000000" } },
  () => {
    const [open, setOpen] = useState(false)
    const [selected, setSelected] = useState(0)
    const values = [kong.cpu.usage, kong.memory.usage, kong.gpu.usage]
    const names = ["CPU", "内存", "GPU"],
      colors = ["#73E0C2", "#E8BC8D", "#A5B3FF"]
    const compact = kong.viewport.width < 220 || kong.viewport.height < 180
    const value = values[selected]
    const label = value === null ? "—" : Math.round(value) + "%"
    return (
      <panel
        class="p-2"
        animate={{ scale: open ? 1 : 0.94 }}
        transition={{ type: "spring", stiffness: 280, damping: 24 }}
        onMouseLeave={() => setOpen(false)}
      >
        <stack>
          {open && !compact ? (
            <panel class="p-4 gap-3 rounded-2xl bg-[#142832]" onDoublePress={() => setOpen(false)}>
              <row class="h-7 shrink-0">
                <text class="text-left font-bold">资源一览</text>
                <text class="w-12 text-xs text-[#A5C4CC]" onPress={() => setOpen(false)}>
                  收起
                </text>
              </row>
              <grid columns={["1fr", "1fr", "1fr"]} rows={["1fr"]} class="gap-2">
                {values.map((current, i) => (
                  <column key={names[i]} class="gap-1" onPress={() => setSelected(i)}>
                    <text
                      class={
                        "h-5 shrink-0 text-xs " +
                        (selected === i ? "text-[#FFFFFF]" : "text-[#91AAB7]")
                      }
                    >
                      {names[i]}
                    </text>
                    <ring
                      id={"expanded-" + i}
                      value={current}
                      thickness={5}
                      durationMs={420}
                      class={"text-xs text-[" + colors[i] + "]"}
                    />
                  </column>
                ))}
              </grid>
              <text class="h-5 shrink-0 text-xs text-[#91AAB7] truncate">
                移出收起 · 点击指标选择 · 背景可拖动
              </text>
            </panel>
          ) : (
            <column
              left={(kong.viewport.width - 72) / 2}
              top={(kong.viewport.height - 72) / 2}
              class="w-18 h-18 p-1 rounded-full bg-[#142832]"
              onMouseEnter={() => setOpen(true)}
              onPress={() => {
                setSelected((i) => (i + 1) % 3)
                setOpen(true)
              }}
              onKeyDown={({ key }) => {
                if (key === "ArrowRight" || key === "ArrowDown") setSelected((i) => (i + 1) % 3)
              }}
            >
              <ring
                id="orb"
                value={value}
                thickness={5}
                class={"text-xs text-[" + colors[selected] + "]"}
              />
              <text class="h-4 shrink-0 text-xs">
                {names[selected]} {label}
              </text>
            </column>
          )}
        </stack>
      </panel>
    )
  },
)
