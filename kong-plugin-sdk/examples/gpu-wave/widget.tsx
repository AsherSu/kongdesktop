import {widget,useState} from "@kong/widget"
export default widget({size:[480,320],material:{type:"none",fallback:"#00000000"}},()=>{
  const [high,toggle]=useState(false)
  return <stack><gpuScene source="main" fallbackImage="assets/still.png"
    uniforms={{amplitude:high?.32:.13}} transitions={{amplitude:{durationMs:720}}}
    onPress={()=>toggle(v=>!v)} fps={30}/></stack>
})

