import { widget } from "@kong/widget"
export default widget({ size: [240, 120] }, () => (
  <panel class="p-3 gap-2">
    <text class="h-8" bind="cpu" />
    <bar class="h-5" id="load" bind="cpu" />
  </panel>
))
