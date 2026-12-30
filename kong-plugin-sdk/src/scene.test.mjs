import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { runInNewContext } from "node:vm"
import { importScene, writeScene } from "../tools/model-import.mjs"
import { createScene } from "./scene.js"
import { createPhysics2D } from "./physics2d.js"
import { createPhysics3D } from "./physics3d.js"
import { seededRandom } from "./physics.js"
import { compile } from "./compile.mjs"
import { launchPackage, validateGpu } from "./gpu.mjs"
const dir = fileURLToPath(new URL("../examples/scene", import.meta.url)),
  file = join(dir, "demo.gltf")
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json")))
const host = join(process.env.KONG_WIDGET_BIN ?? "", "KongPluginHost.exe")
function temp(t) {
  const d = mkdtempSync(join(tmpdir(), "kong-scene-"))
  t.after(() => rmSync(d, { recursive: true, force: true }))
  return d
}
const request = (time, params = {}) => ({
  time,
  event: time ? "frame" : "mount",
  game: [100, 50, 0, false, true, true, 1],
  width: 200,
  height: 100,
  data: {},
  ...params,
})
test("model catalog drives independently sampled poses, crossfade, orbit and picking", async () => {
  const { gpu, report } = await importScene({
    models: [
      { id: "one", file },
      { id: "two", file, position: [0, 0, -2] },
    ],
  })
  assert.equal(report.models[0].frames, 32)
  assert.equal(gpu.textures.e0_tex0.width, 8)
  const buf = Buffer.from(gpu.buffers.e0_mesh0, "base64")
  assert.ok(buf.readFloatLE(16 * 60 * 64 + 4) > buf.readFloatLE(4) + 0.1)
  const scene = createScene("main", gpu.models),
    a = scene.entity("one")
  a.play("Float")
  scene.step(0.5)
  a.pause()
  scene.step(0.5)
  assert.equal(a.time, 0.5)
  a.play("Float", { loop: false, fade: 1 })
  scene.step(0.5)
  assert.equal(scene.props.uniforms.e0_blend, 0.5)
  assert.equal(scene.props.uniforms.e1_frame, 0)
  a.seek(1.8)
  scene.step(0.3)
  assert.equal(a.playing, false)
  assert.equal(scene.pick(50, 50, 100, 100).id, "one")
  a.set({ opacity: 0 })
  assert.equal(scene.pick(50, 50, 100, 100).id, "two")
  scene.camera.orthographic = true
  scene.camera.yaw = Math.PI / 2
  assert.equal(scene.pick(50, 50, 100, 100), null)
  assert.throws(() => a.play("bad"))
  assert.throws(() => a.set({ rx: NaN }))
  assert.throws(() => a.set({ scale: 0 }))
})
test("invalid inputs never replace a working scene or resolve remote resources", async (t) => {
  const d = temp(t),
    bad = join(d, "bad.gltf"),
    spec = JSON.parse(readFileSync(file))
  writeFileSync(join(d, "gpu.json"), "sentinel")
  spec.images[0].uri = "https://example.invalid/tex.png"
  writeFileSync(bad, JSON.stringify(spec))
  await assert.rejects(writeScene(d, { models: [{ id: "one", file: bad }] }), /relative/)
  assert.equal(readFileSync(join(d, "gpu.json"), "utf8"), "sentinel")
  await assert.rejects(
    importScene({
      models: [
        { id: "one", file },
        { id: "one", file },
      ],
    }),
    /unique/,
  )
  await assert.rejects(importScene({ models: [{ id: "one", file, scale: 0 }] }), /transform/)
})
test("model scenes retain geometry outside the launch package and enforces texture bounds", async () => {
  const pack = await compile(dir, manifest)
  validateGpu(pack)
  const launch = launchPackage(pack)
  assert.ok(!launch.gpu)
  assert.ok(launch.script.length < 200000)
  const gpu = JSON.parse(pack.gpu)
  gpu.textures.e0_tex0.height = 22
  assert.throws(() => validateGpu({ ...pack, gpu: JSON.stringify(gpu) }))
  const app = runInNewContext(pack.script + "\nwidget", { console })
  app.render(request(0))
  const frame = app.render(request(100))
  assert.ok(frame.patch)
  assert.match(JSON.stringify(frame.patch), /e0_frame/)
})
for (const n of [2, 3])
  test(n + "D bodies, contacts, distance constraint, ray queries and disposal", () => {
    const w = n === 2 ? createPhysics2D() : createPhysics3D(),
      v = (x, y, z = 0) => [x, y, z].slice(0, n)
    const a = w.add({ position: v(0, 0), shape: "box", size: v(8, 1, 8), mass: 0 }),
      b = w.add({ position: v(0, 2), shape: n === 2 ? "circle" : "sphere", size: 0.5 })
    const events = []
    for (let i = 0; i < 90; i++) events.push(...w.step(1 / 60))
    assert.ok(events.some((e) => e.type === "begin"))
    assert.ok(Math.abs(w.read(b).position[1] - 1) < 0.02)
    assert.equal(w.ray(v(0, 4), v(0, 0)), b)
    w.impulse(b, v(0, 4))
    assert.ok([...w.step(0.05), ...w.step(0.05)].some((e) => e.type === "end"))
    const unlink = w.distance(a, b, 1.1)
    w.step(0.05)
    unlink()
    unlink()
    w.remove(b)
    assert.throws(() => w.read(b))
    assert.throws(() => w.step(5))
    assert.equal(seededRandom(123)(), seededRandom(123)())
  })
test("short taps survive frame coalescing and fire once per loop, including catch-up", async (t) => {
  const d = temp(t)
  writeFileSync(
    join(d, "widget.tsx"),
    `import {widget,useGameLoop,useState} from '@kong/widget'
    export default widget({size:[200,100],game:{hz:30,space:'roam'}},()=>{
      const [a,set]=useState(0)
      for(const rate of [10,30])useGameLoop(({keys,pointer,workArea})=>{
        if(keys.pressed('Space')&&keys.released('Space')&&pointer.pressed&&pointer.released&&pointer.wheel===1&&workArea?.width===1200)set(i=>i+1)
        if(pointer.cancelled)set(i=>i+10)
      },rate)
      return <text>{a+''}</text>})`,
  )
  const app = runInNewContext((await compile(d, manifest)).script + "\nwidget", { console })
  app.render(request(0))
  app.render(request(12, { gameEdges: [256, 256, true, true, false, 120] }))
  assert.equal(
    app.render(request(260, { gameWork: [-10, -20, 1200, 800] })).patch.put[0][1].text,
    "2",
  )
  const blur = { game: [0, 0, 0, false, false, false, 0] }
  app.render(request(310, blur))
  assert.equal(app.render(request(520, blur)).patch.put[0][1].text, "22")
})
test(
  "QuickJS runs both engines with native game edge packets",
  { skip: !existsSync(host) },
  async (t) => {
    const d = temp(t)
    writeFileSync(
      join(d, "widget.tsx"),
      `import {widget,useGameLoop,createPhysics2D,createPhysics3D,useState} from '@kong/widget'
    const a=createPhysics2D(),b=createPhysics3D()
    a.add({shape:'circle',size:.25,position:[0,2]});b.add({shape:'sphere',size:.25,position:[0,2,0]})
    export default widget({size:[200,100],game:{hz:30}},()=>{const [x,set]=useState(0)
      useGameLoop(({dt,keys})=>{a.step(dt);b.step(dt);if(keys.pressed('Space'))set(a.read(1).position[1]+b.read(1).position[1])})
      return <text>{x+''}</text>})`,
    )
    const pack = await compile(d, manifest)
    const input =
      [
        { hello: 1, apiVersion: 2, renderer: 1, allowed: 0 },
        pack,
        request(0),
        request(40, { gameEdges: [256, 256, false, false, false, 0] }),
      ]
        .map((x) => JSON.stringify(x))
        .join("\n") + "\n"
    const r = spawnSync(host, [], { input, encoding: "utf8", windowsHide: true })
    assert.equal(r.status, 0, r.stderr)
    const x = Number(JSON.parse(r.stdout.trim().split("\n").at(-1)).patch.put[0][1].text)
    assert.ok(x > 3 && x < 4)
  },
)
