import { widget, useState } from "@kong/widget"

export default widget({size:[216,144]},()=>{
  const [running,setRunning]=useState(true)
  const seconds=running?24*60+18:24*60+18
  const minutes=String(Math.floor(seconds/60)).padStart(2,"0")
  const remainder=String(seconds%60).padStart(2,"0")
  return <panel class="p-3 gap-2 rounded-2xl bg-[#14211F] overflow-hidden" onPress={()=>setRunning(v=>!v)}>
    <row class="h-6 shrink-0">
      <text class="text-xs font-bold text-[#85EBD0]">FOCUS SESSION</text>
      <text class="text-xs text-[#9AB8AF]">{running?"RUNNING":"PAUSED"}</text>
    </row>
    <row class="grow gap-3">
      <column class="grow gap-1">
        <text class="text-3xl font-bold text-[#F1FBF8]">{minutes}:{remainder}</text>
        <text class="text-xs text-[#9AB8AF]">深度工作 · 点击暂停</text>
      </column>
      <ring id="focus-progress" value={0.68} thickness={5} class="w-12 h-12"/>
    </row>
  </panel>
})
