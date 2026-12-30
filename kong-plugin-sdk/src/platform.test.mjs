import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { PNG } from "pngjs"
import { validateTheme } from "./theme.js"
const repo = fileURLToPath(new URL("../../", import.meta.url))
const native = existsSync(
  join(
    process.env.KONG_WIDGET_BIN ?? join(repo, "build-artifacts/native-rebuild/component-plugins"),
    "KongPluginPreview.exe",
  ),
)
function run(...args) {
  const r = spawnSync(
    process.execPath,
    [join(repo, "kong-plugin-sdk/cli.mjs"), ...args, "--json"],
    { cwd: repo, windowsHide: true, encoding: "utf8", timeout: 90000 },
  )
  const reply = JSON.parse(r.stdout)
  assert.equal(reply.protocol, 1)
  assert.equal(reply.ok, r.status === 0, r.stderr)
  return reply
}
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "kong-platform-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test("structured CLI, editable blank project, permissions and theme validation", (t) => {
  const dir = temp(t),
    project = join(dir, "card")
  assert.equal(run("capabilities").result.actions[0].permission, "media.control")
  assert.equal(run("init", project, "dev.tests.card", "--template", "blank").ok, true)
  writeFileSync(
    join(project, "widget.tsx"),
    `import {widget} from '@kong/widget'
    export default widget({size:[120,120]},()=> <text bind="memory"/>)`,
  )
  assert.equal(run("check", project).error.code, "PERMISSION_REQUIRED")
  assert.deepEqual(run("permissions", project, "--write").result.missing, ["system.memory.read"])
  assert.equal(run("check", join(dir, "missing")).error.code, "ENOENT")
  assert.throws(() => validateTheme({ radius: 999 }))
  const result = run("theme", "kong-plugin-sdk/examples/dusk.json", dir)
  assert.equal(result.result.theme.radius, 16)
  assert.deepEqual(run("theme", "reset", dir).result.theme, {})
})
test(
  "preview respects media grant, typed samples, missing data and asynchronous results",
  { skip: !native },
  (t) => {
    const dir = temp(t),
      file = join(dir, "preview.png"),
      samples = join(dir, "data.json")
    writeFileSync(
      samples,
      JSON.stringify([
        {
          time: 0,
          data: {
            weather: -5,
            media: "Track",
            mediaPlaying: false,
            calendar: "2026-01-11",
            network: 0,
          },
        },
      ]),
    )
    function capture(...args) {
      const r = run(
        "capture",
        "kong-plugin-sdk/examples/now",
        "--out",
        file,
        "--samples",
        samples,
        "--press",
        "30,30",
        ...args,
      )
      assert.equal(r.ok, true, r.error?.message)
      return r.result.layout.labels.map((l) => l.text).join(" ")
    }
    assert.match(capture(), /Track.*-5 °C.*0 B\/s.*PREVIEW_ONLY · 1/)
    const denied = capture("--deny", "media,media-control,calendar,weather")
    assert.doesNotMatch(denied, /Track|2026/)
    assert.match(denied, /PERMISSION_DENIED · 1/)
  },
)
test(
  "clipped, translated gesture geometry agrees with pixels at three DPIs",
  { skip: !native },
  (t) => {
    const dir = temp(t),
      file = join(dir, "preview.png")
    run("init", dir, "dev.tests.motion", "--template", "blank")
    writeFileSync(
      join(dir, "widget.tsx"),
      `import {widget,useState} from '@kong/widget'
    export default widget({size:[200,140]},()=>{
      const [v,set]=useState('')
      return <panel><panel class="w-20 h-20 bg-[#ff0000]" transform={{x:60}} clipPath={[[0,0],[1,0],[0,1]]}
        onPointerDown={()=>set('D')} onPointerUp={e=>set(x=>x+(e.cancelled?'C':'U'))} onPress={()=>set(x=>x+'P')}>
        <text>{v}</text></panel></panel>
    })`,
    )
    for (const dpi of [96, 144, 192]) {
      const r = run("capture", dir, "--dpi", String(dpi), "--press", "70,10", "--out", file)
      assert.equal(r.ok, true, r.error?.message)
      assert.equal(r.result.layout.labels[0].text, "DUP")
      const png = PNG.sync.read(readFileSync(file)),
        k = dpi / 96
      const pixel = (x, y) => png.data[4 * (k * y * png.width + k * x)]
      assert.equal(pixel(66, 6), 255)
      assert.notEqual(pixel(128, 68), 255)
      assert.notEqual(pixel(4, 4), 255)
    }
    assert.equal(run("capture", dir, "--press", "128,68", "--out", file).ok, false)
  },
)
test(
  "direct bindings reuse layout without script IPC and extension has a fixed slot",
  { skip: !native },
  (t) => {
    const dir = temp(t)
    const row = run(
      "profile",
      "kong-plugin-sdk/examples/binding",
      "--frames",
      "4",
    ).result.results.find((r) => r.mode === "data")
    assert.deepEqual([row.samples, row.layouts, row.requests], [4, 0, 0])
    assert.ok("compositorRefreshHz" in row.system)
    const path = join(dir, "plugin.kong")
    assert.ok(run("pack", "kong-plugin-sdk/examples/extension", "--out", path).ok)
    assert.equal(JSON.parse(readFileSync(path)).manifest.slot, "performance.content@1")
    const result = run(
      "simulate",
      "kong-plugin-sdk/examples/pulse",
      "--event",
      "mouse-enter",
      "--frames",
      "0,120,260",
      "--out",
      dir,
    )
    assert.deepEqual(
      result.result.frames.map((f) => f.at),
      [0, 120, 260],
    )
  },
)
