import { widget, kong, useState } from "@kong/widget"
import { scenes, fits } from "./src/scenes"

export default widget({ size: [400, 360] }, () => {
  const [selected, setSelected] = useState(0)
  const [mode, setMode] = useState(0)
  const [dim, setDim] = useState(false)
  const small = kong.viewport.width < 280
  const scene = scenes[selected]
  if (kong.viewport.width < 180 || kong.viewport.height < 180)
    return (
      <stack
        class="rounded-xl bg-[#111D26] overflow-hidden"
        onPress={() => setSelected((i) => (i + 1) % scenes.length)}
      >
        <image src={scene.path} />
        <text left={4} right={4} bottom={4} class="h-6 rounded-lg bg-[#111D26] text-xs">
          {scene.name}
        </text>
      </stack>
    )
  return (
    <panel class="p-4 gap-3 rounded-2xl bg-[#111D26] overflow-hidden">
      <row class="h-7 shrink-0">
        <text class="text-left text-lg font-bold">山野画廊</text>
        {!small && <text class="w-28 text-right text-xs text-[#89A1AE]">LOCAL COLLECTION</text>}
      </row>
      <stack class="rounded-xl bg-[#243643]">
        <image
          src={scene.path}
          fit={fits[mode]}
          opacity={dim ? 0.45 : 1}
          class="rounded-xl"
          onPress={() => setDim((v) => !v)}
        />
        <text left={12} bottom={12} class="w-16 h-6 rounded-lg bg-[#111D26]" zIndex={1}>
          {scene.name}
        </text>
      </stack>
      <grid columns={["1fr", "1fr", "1fr"]} rows={[68]} class="h-20 shrink-0 gap-2">
        {scenes.map((item, i) => (
          <stack key={item.path} class="rounded-lg bg-[#324854]" onPress={() => setSelected(i)}>
            <image src={item.path} opacity={selected === i ? 1 : 0.45} class="rounded-lg" />
            <text left={4} right={4} bottom={4} class="h-5 text-xs rounded-lg bg-[#111D26]">
              {item.name}
            </text>
          </stack>
        ))}
      </grid>
      <grid columns={small ? ["1fr"] : ["1fr", 100]} rows={[24]} class="h-6 shrink-0 gap-2">
        <text class="text-left text-xs text-[#A4BAC5] truncate">
          {small ? scene.name : "点击画面调节透明度 · Tab 键选择"}
        </text>
        {!small && (
          <text onPress={() => setMode((v) => (v + 1) % 3)} class="rounded-lg bg-[#2B4655] text-xs">
            {fits[mode]}
          </text>
        )}
      </grid>
    </panel>
  )
})
