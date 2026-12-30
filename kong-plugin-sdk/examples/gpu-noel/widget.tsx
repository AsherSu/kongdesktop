import { widget, useState } from "@kong/widget"
export default widget(
  { size: [640, 800], material: { type: "none", fallback: "#00000000" } },
  () => {
    const [open, toggle] = useState(false)
    return (
      <stack>
        <gpuScene
          source="main"
          fallbackImage="assets/still.png"
          fps={60}
          input={{ pointer: true }}
          uniforms={{ expansion: open ? 1 : 0 }}
          transitions={{ expansion: { durationMs: open ? 1900 : 2450 } }}
          onPress={() => toggle((v) => !v)}
        />
      </stack>
    )
  },
)
