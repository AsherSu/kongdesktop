import { widget, useState } from "@kong/widget"

export default widget({ size: [320, 168] }, () => {
  const [open, setOpen] = useState(false)
  return (
    <panel class="bg-[#111B2C] rounded-2xl p-4 gap-2">
      <row class="h-7 gap-2">
        <text fit class="text-lg font-bold">
          系统提醒
        </text>
        <text class="text-right text-sm text-[#5FE1C0]">刚刚</text>
      </row>
      <text wrap class={"text-base text-left font-normal" + (open ? "" : " line-clamp-2")}>
        你可以拖动组件边缘调整大小。文字会根据窗口宽度自动换行，点击下方按钮可以查看全部内容。
      </text>
      <text
        fit
        class="text-sm font-medium text-[#5FE1C0] text-left"
        onPress={() => setOpen((value) => !value)}
      >
        {open ? "收起" : "展开全文"}
      </text>
    </panel>
  )
})
