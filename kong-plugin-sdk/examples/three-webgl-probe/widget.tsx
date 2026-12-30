import { widget } from "@kong/widget"

export default widget({ size: [560, 448] }, () => (
  <stack class="overflow-hidden bg-[#09111e]">
    <webScene
      source="web/index.html"
      fallbackImage="assets/still.png"
      fps={30}
      uniforms={{ speed: 0.18 }}
      input={{ pointer: true, wheel: true, dragHeight: 88 }}
    />
  </stack>
))
