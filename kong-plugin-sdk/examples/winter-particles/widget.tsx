import { widget, useState } from "@kong/widget"

export default widget({ size: [560, 448] }, () => {
  const [paused, pause] = useState(false),
    [wave, burst] = useState(0),
    [angle, rotate] = useState(0)
  return (
    <stack class="overflow-hidden bg-[#061126]">
      <image src="assets/night.png" fit="stretch" />
      <particles
        preset="winterTree.v1"
        fallbackImage="assets/tree0.png"
        count={41936}
        snowCount={1070}
        seed={2412}
        bloom={{ intensity: 1, levels: 4 }}
        dragRotate
        yaw={angle}
        burstId={wave}
        paused={paused}
        onPress={() => {
          if (!paused) burst((n) => n + 1)
        }}
        onWheel={(e) => rotate((a) => (a + (e.deltaY > 0 ? 0.2 : -0.2)) % (2 * Math.PI))}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") rotate((a) => (a - 0.2) % (2 * Math.PI))
          if (e.key === "ArrowRight") rotate((a) => (a + 0.2) % (2 * Math.PI))
        }}
      />
      <panel
        right={14}
        bottom={14}
        class="w-8 h-8 rounded-full bg-[#102643]"
        onPress={() => pause((p) => !p)}
      >
        <text class="text-center text-[#ffdf9f]">{paused ? "▶" : "Ⅱ"}</text>
      </panel>
    </stack>
  )
})
