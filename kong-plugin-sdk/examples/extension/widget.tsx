import { widget, useState } from "@kong/widget"
export default widget({ size: [320, 152] }, () => {
  const [large, setLarge] = useState(false)
  return (
    <panel class="p-3" onDoublePress={() => setLarge((v) => !v)}>
      <text class="h-8">CPU</text>
      <ring id="cpu" thickness={large ? 12 : 6} class="grow" bind="cpu" />
    </panel>
  )
})
