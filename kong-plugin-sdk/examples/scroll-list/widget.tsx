import { kong, widget, useState, type NavigationKey } from "@kong/widget"

const colors = [
  ["薄荷", "#5FE1C0"],
  ["海盐", "#82CFFF"],
  ["紫藤", "#B6A6FF"],
  ["蜜桃", "#FFA59E"],
  ["琥珀", "#F7BD73"],
  ["青柠", "#C1E884"],
]
const rowHeight = 40 // h-10

export default widget({ size: [300, 220] }, () => {
  const [offset, setOffset] = useState(0)
  const [selected, select] = useState(0)
  const [focused, setFocused] = useState(false)
  const { width, height } = kong.viewport
  const compact = width < 288 || height < 140
  // 常规布局用 32 + 16 + 28 + 24，紧凑布局只保留内边距、间距和标题。
  const page = height - (compact ? 8 + 4 + 24 : 32 + 16 + 28 + 24)
  const end = Math.max(0, colors.length * rowHeight - page)
  const top = Math.min(offset, end)
  const scroll = (delta: number) => setOffset(Math.max(0, Math.min(end, top + delta)))
  function navigate({ key }: { key: NavigationKey }) {
    if (key === "Home") setOffset(0)
    if (key === "End") setOffset(end)
    if (key === "PageUp") scroll(-page)
    if (key === "PageDown") scroll(page)
    if (key === "ArrowUp") scroll(-rowHeight)
    if (key === "ArrowDown") scroll(rowHeight)
  }

  return (
    <panel class={"bg-[#111B2C] rounded-2xl " + (compact ? "p-1 gap-1" : "p-4 gap-2")}>
      {compact ? (
        <text class={"h-6 shrink-0 text-[" + colors[selected][1] + "]"}>{colors[selected][0]}</text>
      ) : (
        <row class="h-7 shrink-0">
          <text class="text-left text-lg font-bold">配色练习</text>
          <text class="text-right text-sm text-[#AABBD2]">
            {focused ? "方向键翻动" : "滚轮翻动"}
          </text>
        </row>
      )}
      <column
        scrollY={top}
        class="bg-[#18263B]"
        onWheel={({ deltaY }) => scroll(deltaY)}
        onKeyDown={navigate}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        {colors.map(([name, hex], index) => (
          <row
            key={hex}
            class={
              "h-10 shrink-0 p-2 " +
              (width < 100 ? "gap-1" : "gap-3") +
              (selected === index ? " bg-[#283B57]" : "")
            }
            onPress={() => select(index)}
          >
            <column class={"w-6 rounded-lg bg-[" + hex + "]"} />
            <text class="text-left text-sm">{name}</text>
            {width >= 192 && <text class={"text-right text-sm text-[" + hex + "]"}>{hex}</text>}
          </row>
        ))}
      </column>
      {!compact && (
        <row class="h-6 shrink-0">
          <text class={"text-left text-[" + colors[selected][1] + "]"}>
            已选 · {colors[selected][0]}
          </text>
          <text class="text-right text-sm text-[#AABBD2]">Tab 切换 · 回车选择</text>
        </row>
      )}
    </panel>
  )
})
