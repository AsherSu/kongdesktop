import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { runInNewContext } from "node:vm"
import { compile } from "./compile.mjs"
import { overlaps, stepBody, createBehavior } from "./game.js"
import { launchPackage } from "./gpu.mjs"
const robot = fileURLToPath(new URL("../examples/patrol-bot", import.meta.url))
const manifest = JSON.parse(readFileSync(join(robot, "manifest.json")))
const host = join(process.env.KONG_WIDGET_BIN ?? "", "KongPluginHost.exe")
const request = (time, event = "frame", keys = 0, focused = true, target = null) => ({
  time,
  event,
  game: [240, 120, keys, false, true, focused, 0],
  width: 480,
  height: 360,
  data: {},
  target,
})
const load = (pack) => runInNewContext(pack.script + "\nwidget", { console })
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "kong-game-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test("game loop preserves independent clocks across renders and clears held input on blur", async (t) => {
  const dir = temp(t)
  writeFileSync(
    join(dir, "widget.tsx"),
    `import {widget,useState,useGameLoop,useKeyboard,usePointer,playTone} from '@kong/widget'
    export default widget({size:[240,120],game:{hz:30}},()=>{
      const [a,one]=useState(0),[b,two]=useState(0),kb=useKeyboard(),p=usePointer()
      useGameLoop(({dt})=>{if(dt===1/30&&kb.down('KeyA')&&p.x===240)one(x=>x+1)})
      useGameLoop(()=>two(x=>x+1),10)
      return <text onPress={()=>playTone(800)}>{a+'/'+b}</text>
    })`,
  )
  const pack = await compile(dir, { ...manifest, requires: [] })
  assert.ok(pack.manifest.requires.includes("audio.tone"))
  assert.ok(!pack.manifest.requires.includes("desktop.roam"))
  const app = load(pack)
  assert.equal(app.render(request(0, "mount")).gameRate, 30)
  let frame
  for (let t = 10; t <= 1000; t += 10) frame = app.render(request(t, "frame", 1))
  assert.equal(frame.patch.put[0][1].text, "30/10")
  assert.equal(app.render(request(1010, "press", 1, true, 1)).tone[0], 800)
  assert.equal(app.render(request(1020, "frame", 1, false)).tone, undefined)
  assert.equal(app.render(request(1120, "frame", 1, false)).patch.put[0][1].text, "30/11")
  assert.equal(app.render(request(9999, "frame", 1, false)).patch.put[0][1].text, "30/16")
})
test("bounded movement, collision and pet transitions", () => {
  const area = { x: 0, y: 0, width: 100, height: 100 },
    b = { x: 89, y: 10, width: 10, height: 10, vx: 30, vy: 0 }
  stepBody(b, 0.1, area, 50, 0.5)
  assert.deepEqual([b.x, b.vx, b.vy], [90, -15, 5])
  assert.ok(overlaps(area, b))
  assert.equal(overlaps(area, { ...b, x: 100 }), false)
  const pet = createBehavior("idle", { idle: { tap: "wave" } })
  assert.equal(pet.send("tap"), "wave")
  assert.equal(pet.send("unknown"), "wave")
})
test("patrol bot completes a round once, returns to idle and responds to roaming", async () => {
  const pack = await compile(robot, manifest),
    app = load(pack),
    mount = app.render(request(0, "mount"))
  const button = mount.patch.put.find(([, n]) => n.top === 302 && n.left === 16)[0]
  const start = app.render(request(0, "press", 0, true, button))
  assert.equal(start.gameRate, 30)
  assert.equal(start.regions.length, 5)
  let frame
  for (let i = 1; i <= 600; i++) frame = app.render(request(Math.round((i * 1000) / 30)))
  const wallet = frame.storage.data.wallet
  assert.ok(wallet.coins >= 1)
  assert.equal(wallet.coins, wallet.best)
  assert.equal(app.render(request(20500)).storage.revision, frame.storage.revision)
  const roam = request(20600)
  roam.game[6] = -1
  assert.equal(app.render(roam).regions.length, 2)
  assert.equal(app.render(request(20800)).regions.length, 6)
})
test(
  "native QuickJS replays robot input, coin game and persistent results",
  { skip: !existsSync(host) },
  async () => {
    const pack = await compile(robot, manifest),
      mount = load(pack).render(request(0, "mount"))
    const button = mount.patch.put.find(([, n]) => n.top === 302 && n.left === 16)[0]
    const frames = [
      request(0, "mount"),
      request(0, "press", 0, true, button),
      ...Array.from({ length: 602 }, (_, i) => request(Math.round(((i + 1) * 1000) / 30))),
    ]
    const input =
      [{ hello: 1, apiVersion: 2, renderer: 1, allowed: 0 }, launchPackage(pack), ...frames]
        .map((x) => JSON.stringify(x))
        .join("\n") + "\n"
    const r = spawnSync(host, [], {
      input,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 4 << 20,
    })
    assert.equal(r.status, 0, r.stderr)
    const result = JSON.parse(r.stdout.trim().split("\n").at(-1))
    assert.ok(result.storage.data.wallet.coins >= 1)
  },
)
test("offline OBJ conversion normalizes off-center meshes and produces a transparent fallback", (t) => {
  const dir = temp(t),
    file = join(dir, "test.obj")
  writeFileSync(file, "v 100 0 1\nv 100 1 1\nv 101 0 1\nf 1 2 3\n")
  const r = spawnSync(
    process.execPath,
    [join(robot, "../../tools/build-patrol-robot.mjs"), dir, "--import", file],
    { windowsHide: true, encoding: "utf8" },
  )
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(readFileSync(join(dir, "model-info.json"))).triangles, 1)
  assert.ok(readFileSync(join(dir, "assets/robot.png")).length > 100)
})

test("sprite sheet produces a package with two playable frames", async (t) => {
  const dir = temp(t),
    out = join(dir, "assets", "run")
  const r = spawnSync(
    process.execPath,
    [join(robot, "../../tools/split-sprites.mjs"), join(robot, "assets/robot.png"), "240x360", out],
    { encoding: "utf8", windowsHide: true },
  )
  assert.equal(r.status, 0, r.stderr)
  writeFileSync(
    join(dir, "widget.tsx"),
    `import {widget,Sprite} from '@kong/widget'
    export default widget({size:[240,360]},()=> <stack><Sprite fps={10} frames={['assets/run/frame-000.png','assets/run/frame-001.png']}/></stack>)`,
  )
  const app = load(await compile(dir, { ...manifest, requires: [] }))
  assert.match(JSON.stringify(app.render(request(0, "mount"))), /frame-000/)
  assert.match(JSON.stringify(app.render(request(100))), /frame-001/)
})
