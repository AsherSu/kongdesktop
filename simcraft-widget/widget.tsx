import { widget, useState, type CanvasContext, type LinearGradient } from "@kong/widget"

type P = [number, number]
type Paint = string | LinearGradient

const fill = (ctx: CanvasContext, points: number[][], paint: Paint) => {
  ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1])
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1])
  ctx.closePath(); ctx.fill(paint)
}
const lines = (ctx: CanvasContext, paths: number[][][], paint: string, width = 1) => {
  ctx.beginPath()
  paths.forEach(path => { ctx.moveTo(path[0][0], path[0][1]); for (let i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]) })
  ctx.stroke(paint, width)
}

function render(ctx: CanvasContext, time: number, heavy: number) {
  const horizon = 150
  ctx.fillRect(0, 0, 480, 320, {
    type: "linear", start: [0, 0], end: [0, 1],
    stops: [{ offset: 0, color: "#10172C" }, { offset: .56, color: "#32243C" }, { offset: 1, color: "#9A4C52" }]
  })
  ctx.fillCircle(357, 79, 58 + Math.sin(time * .4) * 2, "#603B43")
  ctx.fillCircle(357, 79, 38, "#F1B67F")
  ctx.fillCircle(369, 72, 34, "#D68B73")
  ctx.fillCircle(366, 66, 31, "#F2BD84")
  ctx.fillCircle(378, 58, 4, "#DF9F76")
  const stars: P[] = [[28,39],[74,66],[124,34],[176,57],[214,26],[278,49],[314,25],[421,41],[452,79],[91,23]]
  stars.forEach(([x, y], i) => ctx.fillCircle(x, y, i % 4 === 0 ? 1.8 : 1.1, Math.sin(time * 1.2 + i) > .3 ? "#FFE0B8" : "#B8BBCB"))

  fill(ctx, [[0,102],[69,84],[116,111],[145,horizon],[0,horizon]], "#182137")
  fill(ctx, [[480,91],[408,74],[368,103],[338,horizon],[480,horizon]], "#172035")
  fill(ctx, [[0,123],[82,108],[135,125],[164,horizon],[0,horizon]], "#20243A")
  fill(ctx, [[480,118],[399,102],[350,122],[316,horizon],[480,horizon]], "#1D2339")
  ;[[63,124],[101,132],[392,119],[430,130],[286,139],[198,136]].forEach(([x,y],i) => ctx.fillRect(x,y,5+i%3,2,i%2?"#72BDBA":"#F0A36C"))

  fill(ctx, [[0,53],[129,72],[207,horizon],[148,216],[0,237]], "#253247")
  fill(ctx, [[0,53],[56,61],[132,135],[112,320],[0,320]], "#1C283C")
  fill(ctx, [[480,36],[353,66],[271,horizon],[332,218],[480,235]], "#253047")
  fill(ctx, [[480,36],[420,51],[348,130],[368,320],[480,320]], "#1B273B")
  lines(ctx, [[[0,53],[129,72],[207,horizon]],[[480,36],[353,66],[271,horizon]],[[0,93],[116,107],[164,horizon]],[[480,83],[368,103],[316,horizon]]], "#697487")

  const windows: [number,number,number,number,string][] = [
    [17,78,25,19,"#E3A77C"],[62,118,24,19,"#8AC9C2"],[18,150,33,28,"#D98B7C"],
    [436,63,28,19,"#E1A477"],[391,107,24,21,"#82BDBD"],[428,143,35,29,"#DB8D78"]
  ]
  windows.forEach(([x,y,w,h,color]) => { ctx.fillRect(x,y,w,h,"#111C30"); ctx.fillRect(x+2,y+2,w-4,h-4,color) })

  fill(ctx, [[0,232],[145,216],[215,horizon],[202,176],[0,218]], "#30364A")
  fill(ctx, [[480,231],[331,216],[265,horizon],[279,176],[480,218]], "#30364A")
  fill(ctx, [[201,horizon],[279,horizon],[480,320],[0,320]], { type: "linear", start: [0,0], end: [0,1], stops: [{offset:0,color:"#4A3A50"},{offset:.34,color:"#263246"},{offset:1,color:"#101A2C"}] })
  fill(ctx, [[195,153],[206,151],[33,320],[0,320]], "#1D2839")
  fill(ctx, [[274,151],[285,153],[480,320],[446,320]], "#1B2638")
  lines(ctx, [[[201,horizon],[4,320]],[[279,horizon],[476,320]]], "#E88C76", 1.5)
  ;[[[237,170],[243,170],[244,176],[236,176]],[[234,190],[246,190],[249,201],[231,201]],[[226,222],[253,222],[260,239],[220,239]],[[210,265],[269,265],[282,289],[197,289]]].forEach(points => fill(ctx,points,"#9CA7A9"))
  fill(ctx, [[217,172],[225,170],[194,212],[181,214]], "#345451")
  fill(ctx, [[260,174],[267,177],[315,225],[304,221]], "#5C3B42")
  fill(ctx, [[175,224],[190,221],[125,258],[107,261]], "#54343E")
  fill(ctx, [[295,231],[314,235],[366,271],[346,267]], "#31534F")

  ctx.fillCircle(240,149,15,"#EFA274"); ctx.fillCircle(240,149,7,"#F6D6A4")
  fill(ctx, [[227,151],[253,151],[249,166],[231,166]], "#9C5A58"); ctx.fillRect(236,153,8,12,"#FFE1A2")
  lines(ctx, [[[8,116],[75,125],[151,142],[216,150]],[[474,103],[404,115],[328,137],[264,150]],[[18,116],[67,122],[117,134],[163,145]],[[462,104],[414,112],[365,126],[322,141]]], "#263246", 1.2)
  fill(ctx, [[14,141],[82,149],[82,184],[14,177]], "#111D30"); lines(ctx, [[[14,141],[82,149],[82,184],[14,177],[14,141]]], "#E48B79", 1.2)
  ctx.fillRect(23,151,40,2,"#F3C28B"); ctx.fillRect(23,158,49,2,"#7AC8C0"); ctx.fillRect(23,165,31,2,"#F3C28B")
  fill(ctx, [[408,132],[458,125],[458,158],[408,165]], "#E68F72"); fill(ctx, [[414,137],[451,132],[451,152],[414,157]], "#F6C687")
  lines(ctx, [[[408,132],[458,125],[458,158],[408,165],[408,132]]], "#FFE0A2", 1.4)
  ctx.fillRect(423,140,18,2,"#A34C50"); ctx.fillRect(421,147,21,2,"#A34C50")

  ;[[[31,294],[92,286],[118,290],[82,299],[28,304]],[[133,271],[178,265],[204,268],[173,276],[127,279]],[[296,279],[340,283],[368,290],[332,290],[301,286]],[[390,301],[452,305],[472,314],[416,311],[387,307]]].forEach((points,i) => fill(ctx,points,i%2?"#854F55":"#417E7A"))
  lines(ctx, [[[42,310],[76,307],[100,309]],[[338,300],[373,304],[402,311]],[[162,291],[188,287],[207,289]]], "#88CDC0")

  const rain: P[][] = []
  const count = heavy ? 30 : 12
  for (let i=0;i<count;i++) { const x=(i*71+19)%480; const y=(i*43+time*(86+(i%5)*19))%320; rain.push([[x,y],[x-3,y+4+(i%4)*2]]) }
  lines(ctx,rain,"#9ABBC0",.8)
}

export default widget({ size: [480, 320] }, () => {
  const [heavy, setHeavy] = useState(0)
  return <stack class="rounded-2xl overflow-hidden" onPress={() => setHeavy(value => (value + 1) % 2)}>
    <canvas viewBox={[480,320]} fps={24} draw={(ctx,frame) => render(ctx,frame.time,heavy)} />
    <text left={14} top={12} class="w-32 h-6 rounded-md bg-[#111A2B] text-xs font-bold text-[#F3D2AD]">AFTER RAIN</text>
    <text right={14} top={14} class="w-20 h-5 rounded-md bg-[#111A2B] text-right text-xs text-[#B6C3D0]">02:17 · 東京</text>
    <text left={14} bottom={12} class="w-36 h-5 rounded-md bg-[#111A2B] text-xs text-[#AFCBC8]">{heavy ? "HEAVY RAIN · CLICK" : "MIST RAIN · CLICK"}</text>
    <text right={14} bottom={12} class="w-24 h-5 rounded-md bg-[#111A2B] text-right text-xs text-[#D6B5A0]">STREET STUDY 01</text>
  </stack>
})
