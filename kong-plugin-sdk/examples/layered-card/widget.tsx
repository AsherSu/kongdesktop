import { widget, kong, useState } from "@kong/widget"

export default widget({ size: [320, 240] }, () => {
  const [front, setFront] = useState(false)
  const [selected, setSelected] = useState("点击重叠区域，选择上层卡片")
  const narrow = kong.viewport.width < 280
  return (
    <panel class="p-4 gap-2 rounded-2xl bg-[#101827]">
      <text class="h-7 shrink-0 text-left text-lg font-bold">层叠与渐变</text>
      <text class="h-5 shrink-0 text-left text-xs text-[#AABBD1]">
        同一套布局，同时决定画面与点击位置
      </text>
      <stack class="overflow-hidden">
        <column
          left={0}
          top={8}
          right={narrow ? 20 : 52}
          bottom={24}
          zIndex={front ? 2 : 0}
          class="p-3 rounded-xl bg-gradient-to-br from-[#125A69] to-[#3A9D8A]"
          onPress={() => setSelected("已选 · 青绿卡片")}
        >
          <text class="h-6 shrink-0 text-left font-bold">青绿卡片</text>
          <text class="text-left text-xs">{front ? "当前在最上层" : "部分被另一张卡片覆盖"}</text>
        </column>
        <column
          left={narrow ? 36 : 76}
          top={40}
          right={0}
          bottom={0}
          zIndex={1}
          class="p-3 rounded-xl bg-gradient-to-r from-[#7D3D86] via-[#BD5C83] to-[#D88A6B]"
          onPress={() => setSelected("已选 · 暖霞卡片")}
        >
          <text class="h-6 shrink-0 text-left font-bold">暖霞卡片</text>
          <text class="text-left text-xs">点击后，下方显示选择结果</text>
        </column>
      </stack>
      <row class="h-7 shrink-0 gap-2">
        <text class="text-left text-xs truncate text-[#C9D8E9]">{selected}</text>
        <text
          class="w-20 shrink-0 text-xs rounded-lg bg-[#26364D]"
          onPress={() => setFront((old) => !old)}
        >
          切换层级
        </text>
      </row>
    </panel>
  )
})
