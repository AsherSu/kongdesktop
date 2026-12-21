// 每个桌面实例有自己的状态。双击在圆环和条形图之间切换。
let compact = false

const metrics = [
  ["cpu", "CPU", "#65E6CE"],
  ["memory", "内存", "#96B5FF"],
  ["gpu", "GPU", "#FFBA85"]
]

const widget = {
  // Rust 直接将采样值写入 bind 节点。只有挂载、交互、恢复和尺寸变化才执行 render。
  bindingsOnly: true,
  render({ event, width, height }) {
    if (event === "click") compact = !compact
    const small = width < 280
    const size = Math.round(Math.min(23, width / 19, height / 9))
    const tiles = metrics.map(([id, name, color]) => {
      const gauge = { id, color, bind: id, durationMs: 480, easing: "easeOutCubic" }
      return Column({
        gap: 4, padding: small ? 2 : 8,
        children: [
          Text({ text: name, color, size: small ? 11 : 14, height: 22 }),
          compact
            ? Column({ children: [
                Text({ bind: id, size }),
                Bar({ ...gauge, size: 7 }),
              ] })
            : Ring({ ...gauge, size: small ? 4 : 7 }),
        ]
      })
    })
    return Column({
      padding: small ? 6 : 12, gap: 2,
      children: [
        Row({ background: "#152337", radius: 18, padding: 5, children: tiles }),
        Text({ text: compact ? "双击切换圆环" : "双击切换条形图", size: 11, height: 20 })
      ]
    })
  }
}
