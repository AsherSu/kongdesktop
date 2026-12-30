import { test } from "node:test"
import assert from "node:assert/strict"
import { drawing } from "./canvas.js"
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { PNG } from "pngjs"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const bin =
  process.env.KONG_WIDGET_BIN ?? join(repo, "build-artifacts/native-rebuild/component-plugins")
const host = join(bin, "KongPluginHost.exe")
function setup(t, source) {
  const dir = mkdtempSync(join(tmpdir(), "kong-canvas-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({
      apiVersion: 2,
      id: "dev.test.canvas",
      name: "Canvas",
      version: "1.0.0",
      kind: "widget",
      entry: "widget.tsx",
      permissions: [],
    }),
  )
  writeFileSync(join(dir, "widget.tsx"), source)
  return dir
}
function cli(...args) {
  const r = spawnSync(process.execPath, [join(repo, "kong-plugin-sdk/cli.mjs"), ...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000,
  })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}
test("canvas context scopes transforms, curves and paths and rejects resource abuse", () => {
  let saved
  const result = drawing(
    (ctx) => {
      saved = ctx
      ctx.save()
      ctx.translate(10, 20)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(20, 0)
      ctx.quadraticCurveTo(30, 10, 20, 20)
      ctx.bezierCurveTo(10, 30, 0, 30, 0, 20)
      ctx.closePath()
      ctx.clip()
      ctx.fill("#123")
      ctx.restore()
    },
    [100, 100],
  )
  assert.deepEqual(result.shapes[0].paths[0].slice(0, 4), [10, 20, 30, 20])
  assert.equal(result.shapes[0].color, "#112233ff")
  assert.equal(result.shapes[0].clips.length, 1)
  assert.throws(() => saved.fillRect(0, 0, 1, 1, "#fff"), /inside draw/)
  assert.throws(() => drawing((c) => c.lineTo(0, 0), [100, 100]), /moveTo/)
  assert.throws(() => drawing((c) => c.restore(), [100, 100]), /restore/)
  assert.throws(() => drawing((c) => c.save(), [100, 100]), /balanced/)
  assert.throws(() => drawing((c) => c.fillRect(0, 0, 1, 1, "red"), [100, 100]), /Canvas colors/)
  assert.throws(
    () =>
      drawing(
        (c) => {
          for (let i = 0; i < 129; i++) c.fillRect(0, 0, 1, 1, "#fff")
        },
        [100, 100],
      ),
    /128/,
  )
})
test(
  "native canvas fills, alpha, curved clips, transforms and deterministic frames",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const dir = setup(
      t,
      `import {widget} from "@kong/widget"
      export default widget({size:[120,120]},()=> <canvas viewBox={[120,120]} fps={30}
        draw={(ctx,frame)=>{
          ctx.fillRect(0,0,120,120,"#000")
          ctx.save()
          ctx.translate(10,10)
          ctx.beginPath()
          ctx.moveTo(0,0)
          ctx.lineTo(100,0)
          ctx.lineTo(100,100)
          ctx.lineTo(0,100)
          ctx.closePath()
          ctx.clip()
          ctx.fillRect(0,0,100,100,{type:"linear",interpolation:"srgb",stops:[
            {offset:0,color:"#ff0000"},{offset:1,color:"#0000ff"}]})
          ctx.fillCircle(50,50,20,"#00ff0080")
          ctx.restore()
          ctx.fillRect(frame.time>=1?100:0,0,20,20,"#fff")
        }}/>)`,
    )
    const image = join(dir, "frame.png")
    for (const dpi of [96, 144, 192]) {
      const capture = (time) =>
        cli("capture", dir, "--out", image, "--dpi", String(dpi), "--at", String(time))
      const sample = (x, y) => {
        const png = PNG.sync.read(readFileSync(image)),
          i = (Math.round((y * dpi) / 96) * png.width + Math.round((x * dpi) / 96)) * 4
        return [...png.data.subarray(i, i + 4)]
      }
      capture(0)
      const first = readFileSync(image)
      assert.deepEqual(sample(5, 5), [255, 255, 255, 255])
      assert.deepEqual(sample(5, 60), [0, 0, 0, 255])
      const left = sample(20, 60),
        right = sample(100, 60)
      assert.ok(left[0] > 200 && left[2] < 50)
      assert.ok(right[2] > 200 && right[0] < 50)
      assert.ok(sample(60, 60)[1] >= 127)
      capture(1000)
      assert.deepEqual(sample(5, 5), [0, 0, 0, 255])
      assert.deepEqual(sample(110, 5), [255, 255, 255, 255])
      capture(0)
      assert.deepEqual(readFileSync(image), first)
    }
  },
)
test(
  "sample timestamps retain repeated readings and curves preserve missing-data gaps",
  { skip: !existsSync(host) },
  (t) => {
    const project = join(repo, "kong-plugin-sdk/examples/trends")
    const dir = setup(t, "")
    const file = join(dir, "trends.kong")
    cli("pack", project, "--out", file)
    const pack = JSON.parse(readFileSync(file, "utf8"))
    const input = [
      pack,
      ...[null, 20, 20, null, 40].map((value, i) => ({
        event: i ? "update" : "mount",
        width: 400,
        height: 300,
        time: i * 1000,
        sampleTime: i * 1000,
        data: { cpu: value, memory: 50, gpu: 10 },
      })),
    ]
    const run = spawnSync(host, [], {
      input: input.map(JSON.stringify).join("\n") + "\n",
      encoding: "utf8",
      windowsHide: true,
    })
    assert.equal(run.status, 0, run.stderr)
    const frames = run.stdout.trim().split("\n").map(JSON.parse)
    const draw = (frame) => JSON.parse(frame[1].find((op) => op[0] === 6)[8])
    assert.ok(frames[2][1], "equal readings with a new timestamp still update history")
    const strokes = draw(frames[4]).shapes.filter((s) => s.width === 2)
    assert.equal(strokes[0].paths.length, 2)
  },
)
test(
  "144 Hz keeps 6 ms intervals and paces slower sibling canvases",
  { skip: !existsSync(host) },
  (t) => {
    const dir = setup(
      t,
      `import { widget } from "@kong/widget"
    export default widget({size:[120,120]},()=> <stack>
      <canvas viewBox={[120,120]} fps={144} draw={c=>c.fillRect(0,0,1,1,"#fff")}/>
      <canvas viewBox={[120,120]} fps={30} draw={c=>c.fillRect(0,0,1,1,"#abc")}/>
    </stack>)`,
    )
    const file = join(dir, "test.kong")
    cli("pack", dir, "--out", file)
    const pack = JSON.parse(readFileSync(file, "utf8"))
    assert.ok(pack.manifest.requires.includes("canvas.highRefresh"))
    const frames = Array.from({ length: 145 }, (_, i) => ({
      event: i ? "frame" : "mount",
      width: 120,
      height: 120,
      time: Math.floor((i * 1000) / 144),
      data: {},
    }))
    const result = spawnSync(host, [], {
      input:
        [{ hello: 1, apiVersion: 2, allowed: 0, renderer: 1 }, pack, ...frames]
          .map((x) => JSON.stringify(x))
          .join("\n") + "\n",
      encoding: "utf8",
      windowsHide: true,
      timeout: 10000,
    })
    assert.equal(result.status, 0, result.stderr)
    const replies = result.stdout.trim().split("\n").map(JSON.parse).slice(1)
    const ids = replies[0].patch.put.filter(([, p]) => p.drawing).map(([id]) => id)
    assert.ok(replies.every((r) => r.frameRate === 144))
    assert.deepEqual(
      ids.map((id) => replies.slice(1).filter((r) => r.patch.put.some(([i]) => i === id)).length),
      [144, 30],
    )
  },
)
test("145 fps is above the Canvas budget", { skip: !existsSync(host) }, (t) => {
  const dir = setup(
    t,
    `import { widget } from "@kong/widget"
    export default widget({size:[120,120]},()=> <canvas viewBox={[120,120]} fps={145} draw={()=>{}}/>)`,
  )
  const r = spawnSync(process.execPath, [join(repo, "kong-plugin-sdk/cli.mjs"), "check", dir], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000,
  })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /between 0 and 144/)
})
