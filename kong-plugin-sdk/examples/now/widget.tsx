import { widget, kong, usePersistentState, useState } from "@kong/widget"
export default widget({ size: [400, 200], state: { version: 1 } }, () => {
  const [count, increment] = usePersistentState("clicks", 0)
  const [status, setStatus] = useState("Play / Pause")
  const [down, setDown] = useState(false)
  return (
    <panel
      class="p-3 gap-1"
      onPointerDown={() => setDown(true)}
      onPointerUp={() => setDown(false)}
      onPress={() => {
        increment((n) => n + 1)
        kong.media.toggle().then(
          () => setStatus("OK"),
          (e) => setStatus(e.code),
        )
      }}
    >
      <text class="h-7 truncate">
        {kong.media.title ?? "—"} · {kong.media.artist ?? "—"}
      </text>
      <text class="h-7">
        {kong.calendar.date ?? "—"} · {kong.weather.temperature ?? "—"} °C
      </text>
      <text class="h-7">{kong.network.downloadBytesPerSecond ?? "—"} B/s</text>
      <text class="h-7">{kong.memory.usedBytes ?? "—"} B</text>
      <text class="h-7" animate={{ x: down ? 8 : 0 }} transition={{ durationMs: 160 }}>
        {status} · {count}
      </text>
    </panel>
  )
})
