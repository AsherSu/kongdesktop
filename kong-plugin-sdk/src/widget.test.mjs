import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
import { compile } from "./compile.mjs"
import { runInNewContext } from "node:vm"
import { mkdtempSync as makeTempDirectory, rmSync as removeTempDirectory } from "node:fs"
import { PNG } from "pngjs"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const bin =
  process.env.KONG_WIDGET_BIN ?? join(repo, "build-artifacts/native-rebuild/component-plugins")
const host = join(bin, "KongPluginHost.exe")
const cli = (...args) => {
  const result = spawnSync(process.execPath, [join(repo, "kong-plugin-sdk/cli.mjs"), ...args], {
    encoding: "utf8",
    windowsHide: true,
  })
  assert.equal(result.status, 0, result.stderr)
  return args.includes("--json") ? JSON.stringify(JSON.parse(result.stdout).result) : result.stdout
}
const widget = `import { widget, kong, useState } from "@kong/widget"
export default widget({size:[240,120]},()=>{
  const [inside,setInside]=useState(false)
  const cpu=kong.cpu.usage
  return <panel onMouseEnter={()=>setInside(true)} onMouseLeave={()=>setInside(false)}>
    <text>{cpu===null?"—":Math.round(cpu)+"%"}</text>
    {inside&&<text>{kong.memory.usage??"—"}</text>}
  </panel>
})`
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "kong-widget-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const manifest = {
    apiVersion: 2,
    id: "dev.test.cpu",
    version: "1.0.0",
    name: "CPU",
    kind: "widget",
    entry: "widget.tsx",
    permissions: ["system.cpu.read", "system.memory.read"],
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest))
  writeFileSync(join(dir, "widget.tsx"), widget)
  return { dir, manifest }
}

test("circle submits a bounded native summary and mounts detail only while expanded", async (t) => {
  const dir = makeTempDirectory(join(tmpdir(), "kong-circle-"))
  t.after(() => removeTempDirectory(dir, { recursive: true, force: true }))
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({
      id: "dev.test.circle",
      name: "Circle",
      version: "1.0.0",
      kind: "extension",
      slot: "island.circle@1",
      entry: "widget.tsx",
      permissions: ["system.network.read"],
    }),
  )
  writeFileSync(
    join(dir, "widget.tsx"),
    `import {circle,kong,useState} from "@kong/widget"
    export default circle({size:[240,120],summary:()=>({value:String(Math.round(kong.network.downloadBytesPerSecond??0)),hint:"Network status",state:"active",badge:2,progress:.5,detail:{template:"metrics",title:"Network",metrics:[{label:"Down",value:"4K/s"}]}})},()=>{
      const [count,setCount]=useState(0)
      return <panel onPress={()=>setCount(v=>v+1)}><text>DETAIL {count}</text></panel>
    })`,
  )
  const pack = await compile(dir, JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")))
  const exports = runInNewContext(pack.script + "\nentry", { console })
  const app = exports.default
  const base = {
    width: 240,
    height: 120,
    allowed: 8,
    data: { network: 4096, networkUpload: 512 },
    time: 0,
    sampleTime: 1,
  }
  const collapsed = app.render({ ...base, event: "mount", circleExpanded: false })
  assert.deepEqual(JSON.parse(JSON.stringify(collapsed.circle)), {
    value: "4096",
    hint: "Network status",
    state: "active",
    badge: 2,
    progress: 0.5,
    detail: { template: "metrics", title: "Network", metrics: [{ label: "Down", value: "4K/s" }] },
  })
  assert.equal(collapsed.dependencies, 8)
  assert.equal(
    collapsed.patch.put.some(([, node]) => node.text?.startsWith("DETAIL")),
    false,
  )
  const opened = app.render({ ...base, event: "resize", circleExpanded: true, time: 16 })
  assert.equal(
    opened.patch.put.some(([, node]) => node.text?.startsWith("DETAIL")),
    true,
  )
})

test("storage volumes are exposed only through the explicit disk-read permission", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kong-storage-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const manifest = {
    apiVersion: 2,
    id: "dev.test.storage",
    name: "Storage",
    version: "1.0.0",
    kind: "widget",
    entry: "widget.tsx",
    permissions: ["system.storage.read"],
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest))
  writeFileSync(
    join(dir, "widget.tsx"),
    `import {widget,kong} from "@kong/widget"
    export default widget({size:[200,100]},()=>{
      const status=kong.storage.status
      const volumes=kong.storage.volumes
      const count=volumes===null?0:JSON.parse(volumes).length
      return <panel><text>{status}</text><text>{String(count)}</text></panel>
    })`,
  )
  const pack = await compile(dir, manifest)
  assert.ok(pack.manifest.requires.includes("data.storage"))
  const app = runInNewContext(pack.script + "\nentry", { console }).default
  const snapshot = JSON.stringify([
    { name: "C:", totalBytes: 1000, freeBytes: 400, availableBytes: 350 },
  ])
  const ready = app.render({
    event: "mount",
    width: 200,
    height: 100,
    allowed: 1 << 10,
    data: { storage: snapshot },
    time: 0,
    sampleTime: 1,
  })
  assert.equal(ready.dependencies, 1 << 10)
  assert.match(JSON.stringify(ready.patch), /"ready"/)
  assert.match(JSON.stringify(ready.patch), /"1"/)
  const denied = app.render({
    event: "update",
    width: 200,
    height: 100,
    allowed: 0,
    data: { storage: null },
    time: 16,
    sampleTime: 2,
  })
  assert.match(JSON.stringify(denied.patch), /"denied"/)
})

test(
  "native overlapping cards share stacking order for paint, clicks and keyboard activation",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    writeFileSync(
      join(dir, "widget.tsx"),
      `import {widget,useState} from "@kong/widget"
      export default widget({size:[240,120]},()=>{
        const [front,setFront]=useState(false)
        const [selected,setSelected]=useState("ready")
        return <stack class="bg-[#101820] overflow-hidden">
          <column left={10} top={10} class="w-36 h-16 bg-gradient-to-r from-[#FF0000] to-[#0000FF]"
            zIndex={front?2:0} onPress={()=>setSelected("red-blue")}>
            <text>A</text>
          </column>
          <column left={80} top={30} class="w-36 h-16 bg-gradient-to-b from-[#00FF00] to-[#00FF00]"
            zIndex={1} onPress={()=>setSelected("green")}><text>B</text></column>
          <text left={10} bottom={0} class="w-36 h-5 text-xs">{selected}</text>
          <text right={0} top={0} zIndex={4} class="w-14 h-5 text-xs"
            onPress={()=>setFront(v=>!v)}>flip</text>
        </stack>
      })`,
    )
    const image = join(dir, "layers.png")
    const sample = (png, x, y, dpi) => [
      ...png.data.subarray(
        (Math.round((y * dpi) / 96) * png.width + Math.round((x * dpi) / 96)) * 4,
        (Math.round((y * dpi) / 96) * png.width + Math.round((x * dpi) / 96)) * 4 + 4,
      ),
    ]
    for (const dpi of [96, 144, 192]) {
      const run = (...args) =>
        JSON.parse(cli("capture", dir, "--out", image, "--dpi", String(dpi), ...args)).layout
      const before = run("--press", "100,50")
      assert.ok(before.labels.some((l) => l.text === "green"))
      let png = PNG.sync.read(readFileSync(image))
      assert.deepEqual(sample(png, 100, 50, dpi), [0, 255, 0, 255])
      const after = run("--keys", "Tab,Tab,Tab,Enter", "--press", "100,50")
      assert.ok(after.labels.some((l) => l.text === "red-blue"))
      png = PNG.sync.read(readFileSync(image))
      const [red, green, blue, alpha] = sample(png, 100, 50, dpi)
      assert.ok(red > 40 && blue > 100 && green < 10 && alpha === 255)
      assert.deepEqual(after.warnings, [])
    }
  },
)

test(
  "gradient and positioning inputs are checked before a scene is displayed",
  { skip: !existsSync(host) },
  async (t) => {
    const { dir, manifest } = setup(t)
    for (const [props, error] of [
      ["left={4097}", /left must be between/],
      ["zIndex={0.5}", /zIndex must be an integer/],
      [
        'background={{type:"linear",start:[0,0],end:[0,0],stops:[{offset:0,color:"#f00"},{offset:1,color:"#00f"}]}}',
        /invalid linear gradient/,
      ],
      [
        'background={{type:"linear",stops:[{offset:0.8,color:"#f00"},{offset:0.2,color:"#00f"}]}}',
        /invalid linear gradient/,
      ],
      [
        'class="bg-repeating-gradient-to-r from-[#FF0000] to-[#0000FF]"',
        /non-repeating linear gradient/,
      ],
    ]) {
      writeFileSync(
        join(dir, "widget.tsx"),
        `import {widget} from "@kong/widget"
        export default widget({size:[240,120]},()=> <panel ${props}><text>test</text></panel>)`,
      )
      const pack = await compile(dir, manifest)
      const result = spawnSync(host, [], {
        input:
          [pack, { event: "mount", width: 240, height: 120, data: {} }]
            .map(JSON.stringify)
            .join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
        windowsHide: true,
      })
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, error)
    }
  },
)

test(
  "gradient objects repaint, switch to solid fill and expose diagnostic stops",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    writeFileSync(
      join(dir, "widget.tsx"),
      `import {widget,useState} from "@kong/widget"
      export default widget({size:[240,120]},()=>{
        const [solid,setSolid]=useState(false)
        return <panel class="bg-[#135724]" onPress={()=>setSolid(v=>!v)} onDoublePress={()=>setSolid(v=>!v)}
          background={solid?undefined:{type:"linear",interpolation:"srgb",stops:[
            {offset:0,color:"#FF0000"},{offset:0.5,color:"#00FF00"},{offset:1,color:"#0000FF"}
          ]}}><text>toggle</text></panel>
      })`,
    )
    const report = JSON.parse(cli("check", dir, "--json"))
    const gradient = report.frames[0].paint.linearGradients[0]
    assert.deepEqual(
      gradient.stops.map((s) => s.color),
      ["#FF0000FF", "#00FF00FF", "#0000FFFF"],
    )
    assert.equal(gradient.linear, false)
    const changed = report.frames.find((f) => f.event === "click")
    assert.ok(changed.ops, "changing only gradient metadata still emits a frame")
    assert.deepEqual(changed.paint.linearGradients, {})
    const image = join(dir, "toggle.png")
    const color = (...args) => {
      cli("capture", dir, "--out", image, ...args)
      const png = PNG.sync.read(readFileSync(image)),
        i = (20 * png.width + 12) * 4
      return [...png.data.subarray(i, i + 4)]
    }
    const first = color()
    assert.ok(first[0] > 200 && first[1] < 40 && first[2] < 5)
    assert.deepEqual(color("--press", "12,20"), [0x13, 0x57, 0x24, 255])
    assert.deepEqual(color("--keys", "Tab,Enter,Enter"), first)
  },
)
test("type checking, permission checks, import boundaries and editor types", async (t) => {
  const { dir, manifest } = setup(t)
  await assert.rejects(compile(dir, { ...manifest, permissions: [] }), /system.cpu.read/)
  for (const [src, error] of [
    [widget.replace("cpu.usage", "cpu.usgae"), /widget.tsx.*usgae/],
    [widget + "\nconst bad=kong.cpu.usage", /inside the widget/],
    [widget.replace("const cpu=kong.cpu.usage", "const cpu=kong.cpu.usage=2"), /read-only/],
    ['import "node:fs"\n' + widget, /Only @kong/],
  ]) {
    writeFileSync(join(dir, "widget.tsx"), src)
    await assert.rejects(compile(dir, manifest), error)
  }
  const project = join(dir, "created")
  cli("init", project, "dev.test.card")
  const tsc = join(repo, "kong-plugin-sdk/node_modules/typescript/bin/tsc")
  const result = spawnSync(process.execPath, [tsc, "-p", project], {
    encoding: "utf8",
    windowsHide: true,
  })
  assert.equal(result.status, 0, result.stdout)
  const file = join(dir, "demo.kong")
  cli("pack", project, "--out", file)
  cli("edit", file, join(dir, "copy"))
  assert.equal(
    readFileSync(join(dir, "copy/widget.tsx"), "utf8"),
    readFileSync(join(project, "widget.tsx"), "utf8"),
  )
})
test(
  "TSX console is opt-in on the worker pipe and does not alter render replies",
  { skip: !existsSync(host) },
  async (t) => {
    const { dir, manifest } = setup(t)
    writeFileSync(
      join(dir, "widget.tsx"),
      widget.replace(
        "const cpu=kong.cpu.usage",
        `
      console.log("started")
      console.debug("view", {index:2})
      console.info("line\\n2")
      console.warn("waiting")
      console.error("retry")
      console.log("x".repeat(255)+"🌙")
      const cpu=kong.cpu.usage`,
      ),
    )
    const pack = await compile(dir, manifest)
    const input =
      [pack, { event: "mount", width: 240, height: 120, data: { cpu: 33 } }]
        .map((v) => JSON.stringify(v))
        .join("\n") + "\n"
    const run = (args) => {
      const result = spawnSync(host, args, {
        input,
        encoding: "utf8",
        windowsHide: true,
        timeout: 4000,
      })
      assert.equal(result.status, 0, result.stderr)
      return result.stdout.trim()
    }
    const plain = run([])
    const [prefix, frame] = run(["--console"]).split("\t")
    assert.equal(frame, plain)
    assert.equal(prefix[0], "@")
    assert.deepEqual(JSON.parse(prefix.slice(1)), [
      ["info", "started"],
      ["debug", 'view {"index":2}'],
      ["info", "line\n2"],
      ["warn", "waiting"],
      ["error", "retry"],
      ["info", "x".repeat(255)],
    ])
  },
)
test(
  "QuickJS filters permissions, tracks branches, skips unchanged snapshots and relayouts on resize",
  { skip: !existsSync(host) },
  async (t) => {
    const { dir, manifest } = setup(t)
    const pack = await compile(dir, manifest)
    const frames = [
      "mount",
      "update",
      "update",
      "update",
      "enter",
      "leave",
      "update",
      "resize",
    ].map((event, i) => ({
      event,
      width: i === 7 ? 300 : 240,
      height: 120,
      data: { cpu: i === 0 ? null : i === 1 ? 0 : 37.6, memory: i === 6 ? 60 : 55, gpu: 50 },
    }))
    function run(pkg) {
      const r = spawnSync(host, [], {
        input: [pkg, ...frames].map((v) => JSON.stringify(v)).join("\n") + "\n",
        timeout: 4000,
        encoding: "utf8",
        windowsHide: true,
      })
      assert.equal(r.status, 0, r.stderr)
      return r.stdout
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s))
    }
    const results = run(pack)
    assert.deepEqual(
      results.map(([, ops]) => ops?.[0][8] ?? null),
      ["—", "0%", "38%", null, "38%", "38%", null, "38%"],
    )
    assert.deepEqual(
      results.map((r) => r[2]),
      [1, 1, 1, 1, 3, 1, 1, 1],
    )
    assert.equal(results[4][1][1][8], "55")
    assert.equal(results[7][1][0][4], 300)
    const denied = run({ ...pack, manifest: { ...manifest, permissions: [] } })
    assert.equal(denied[0][2], 0)
    assert.equal(denied[4][1][1][8], "—")
  },
)
test(
  "version handshake rejects unsupported features and intersects runtime grants with the manifest",
  { skip: !existsSync(host) },
  async (t) => {
    const { dir, manifest } = setup(t)
    const contract = JSON.parse(cli("capabilities"))
    const hello = { hello: contract.protocol, apiVersion: contract.apiVersion, allowed: 6 }
    const run = (...messages) =>
      spawnSync(host, [], {
        input: messages.map((m) => JSON.stringify(m)).join("\n") + "\n",
        encoding: "utf8",
        windowsHide: true,
        timeout: 5000,
      })
    assert.match(run({ ...hello, hello: 99 }).stderr, /incompatible widget protocol/)
    writeFileSync(
      join(dir, "widget.tsx"),
      widget.replace('cpu===null?"—":Math.round(cpu)+"%"', "kong.cpu.status"),
    )
    const pack = await compile(dir, { ...manifest, requires: ["layout.flex"] })
    assert.match(
      run({ ...pack, manifest: { ...pack.manifest, apiVersion: 1 } }).stderr,
      /unsupported widget API version/,
    )
    const frame = {
      width: 240,
      height: 120,
      event: "mount",
      data: { cpu: 84, memory: 62, gpu: 91 },
    }
    const result = run(hello, pack, frame, { ...frame, event: "enter" })
    assert.equal(result.status, 0, result.stderr)
    const [ack, initial, hover] = result.stdout
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s))
    assert.deepEqual(ack, contract)
    assert.equal(initial[1][0][8], "denied")
    assert.equal(initial[2], 0)
    assert.equal(hover[2], 2)
    assert.equal(hover[1][1][8], "62")
    for (const action of [
      { event: "key", key: "A" },
      { event: "key", key: "Enter" },
      { event: "wheel", delta: 0 },
      { event: "wheel", delta: 4097 },
    ]) {
      assert.match(run(hello, pack, frame, { ...frame, ...action }).stderr, /invalid event/)
    }
    pack.manifest.requires = ["unknown.feature"]
    assert.match(run(hello, pack).stderr, /unsupported widget capability/)
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(pack.manifest))
    const bad = spawnSync(
      process.execPath,
      [join(repo, "kong-plugin-sdk/cli.mjs"), "pack", dir, join(dir, "bad.kong")],
      { encoding: "utf8", windowsHide: true },
    )
    assert.notEqual(bad.status, 0)
    assert.match(bad.stderr, /unknown.feature/)
  },
)
test(
  "the desktop transport sends only edited nodes, keeps handlers local and routes nested hover",
  { skip: !existsSync(host) },
  async (t) => {
    const { dir, manifest } = setup(t)
    writeFileSync(
      join(dir, "widget.tsx"),
      `import { widget, kong, useState } from "@kong/widget"
      export default widget({size:[240,120]},()=>{
        const [over,setOver]=useState(false)
        const [selected,setSelected]=useState(false)
        const [count,setCount]=useState(0)
        return <panel onMouseEnter={()=>setCount(n=>n+1)}>
          <text>{count}</text>
          <text onPress={()=>setSelected(s=>!s)}
            onMouseEnter={()=>setOver(true)} onMouseLeave={()=>setOver(false)}>
            {selected ? "chosen" : over ? kong.memory.usage : kong.cpu.usage}
          </text>
          <text onMouseEnter={()=>{}}>sibling</text>
        </panel>
      })`,
    )
    const pack = await compile(dir, manifest)
    assert.ok(pack.manifest.requires.includes("scene.patch"))
    const run = (...events) => {
      const frames = events.map((e) => ({
        event: "update",
        width: 240,
        height: 120,
        data: { cpu: 45, memory: 61 },
        ...e,
      }))
      const result = spawnSync(host, [], {
        input:
          [{ hello: 1, apiVersion: 2, allowed: 3, renderer: 1 }, pack, ...frames]
            .map((v) => JSON.stringify(v))
            .join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
        windowsHide: true,
      })
      assert.equal(result.status, 0, result.stderr)
      return result.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .slice(1)
    }
    const mount = { event: "mount", data: { cpu: 22, memory: 61 } }
    const [first, update, unchanged] = run(mount, {}, {})
    assert.equal(first.scene, undefined)
    assert.equal(first.patch.put.length, 4)
    const [target] = first.patch.put.find(([, props]) => props.text === "22")
    const [sibling] = first.patch.put.find(([, props]) => props.text === "sibling")
    assert.equal(update.patch.put.length, 1)
    assert.equal(update.patch.put[0][0], target)
    assert.equal(unchanged, null)
    const [, enter, move, press] = run(
      mount,
      { event: "enter", target },
      { event: "enter", target: sibling },
      { event: "press", target },
    )
    assert.equal(enter.dependencies, 2)
    assert.equal(move.dependencies, 1)
    assert.equal(move.patch.put.length, 1, "the parent did not receive a second enter")
    assert.equal(press.patch.put[0][1].text, "chosen")
    assert.equal(press.dependencies, 0)
  },
)
test(
  "native layout measures mixed labels, reports clipping and distinguishes requested ellipsis",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    const src = `import { widget, kong, useState } from "@kong/widget"
      export default widget({size:[240,120]},()=>{
        const [flip,toggle]=useState(false)
        return <panel>
          <text class={flip?"text-right font-bold truncate":"text-left font-normal truncate"}
            onPress={()=>toggle(old=>!old)}>CPU 使用率提醒 · 请检查当前设置</text>
          <text class="font-light">{kong.viewport.width}x{kong.viewport.height}</text>
        </panel>
      })`
    const file = join(dir, "widget.tsx"),
      image = join(dir, "label.png")
    writeFileSync(file, src)
    const report = JSON.parse(
      cli("check", dir, "--json", "--layout", "--size", "144x96", "--dpi", "144"),
    )
    assert.equal(report.frames[0].ops[1][8], "144x96")
    assert.deepEqual(report.layout.warnings, [])
    const [label, viewport] = report.layout.labels
    assert.equal(viewport.text, "144x96")
    assert.equal(viewport.weight, 300)
    assert.ok(label.naturalWidth > label.width && label.trimmed)
    assert.equal(label.weight, 400)
    assert.equal(label.align, "left")
    const capture = (...args) => JSON.parse(cli("capture", dir, "--out", image, ...args)).layout
    const clicked = capture("--size", "144x96", "--dpi", "144", "--press", "72,30")
    const png = PNG.sync.read(readFileSync(image))
    assert.deepEqual([png.width, png.height], [216, 144])
    assert.equal(clicked.labels[0].weight, 700)
    assert.equal(clicked.labels[0].align, "right")
    assert.equal(clicked.labels[0].trimmed, true)
    assert.equal(capture("--size", "460x120").labels[0].trimmed, false)
    writeFileSync(file, src.replaceAll(" truncate", ""))
    const bad = spawnSync(
      process.execPath,
      [
        join(repo, "kong-plugin-sdk/cli.mjs"),
        "check",
        dir,
        "--json",
        "--layout",
        "--size",
        "144x96",
      ],
      { encoding: "utf8", windowsHide: true },
    )
    assert.equal(bad.status, 1)
    assert.equal(JSON.parse(bad.stdout).result.layout.warnings[0].reason, "width")
    assert.throws(() => capture("--size", "80x16"), /80.2048/)
    assert.throws(() => capture("--dpi", "0"), /Invalid --dpi/)
  },
)
test(
  "measured title, wrapped paragraph and click target use the same geometry at different DPIs",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    const lesson = join(repo, "kong-plugin-sdk/examples/text-layout")
    const image = join(dir, "lesson.png")
    const report = JSON.parse(cli("check", lesson, "--json", "--layout"))
    const [title, time, body, action] = report.layout.labels
    assert.deepEqual(report.layout.warnings, [])
    assert.ok(title.width >= title.naturalWidth && title.width - title.naturalWidth < 1)
    assert.equal(time.x, title.x + title.width + 8)
    assert.ok(body.lines > 2 && body.trimmed && body.requiredHeight < body.naturalHeight)
    assert.equal(action.y, body.y + body.height + 8)
    assert.equal(report.frames[0].ops.at(-1)[3], action.y)
    const press = [action.x + 8, Math.round(action.y + action.height / 2)].join(",")
    const capture = (...args) => JSON.parse(cli("capture", lesson, "--out", image, ...args)).layout
    const open = capture("--press", press, "--dpi", "144")
    assert.deepEqual(open.warnings, [])
    assert.equal(open.labels[2].trimmed, false)
    assert.ok(open.labels[3].y > action.y)
    assert.equal(open.labels[3].text, "收起")
    const narrow = capture("--size", "210x240", "--dpi", "120", "--press", press)
    assert.ok(narrow.labels[2].lines > open.labels[2].lines)
    assert.ok(narrow.labels[3].y > open.labels[3].y)
    assert.deepEqual(narrow.warnings, [])
    const src = readFileSync(join(lesson, "widget.tsx"), "utf8")
    for (const [replacement, pattern] of [
      ["line-clamp-9", /line-clamp/],
      ["truncate", /line-clamp/],
    ]) {
      writeFileSync(join(dir, "widget.tsx"), src.replace("line-clamp-2", replacement))
      assert.throws(() => cli("check", dir), pattern)
    }
  },
)
test(
  "scrolling clips both paint and input across DPI and keyboard focus changes",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    const lesson = join(repo, "kong-plugin-sdk/examples/scroll-list")
    const image = join(dir, "colors.png")
    const capture = (...args) => {
      const { layout } = JSON.parse(cli("capture", lesson, "--out", image, ...args))
      assert.deepEqual(layout.warnings, [])
      return layout.labels
    }
    const normal = capture()
    assert.deepEqual(
      normal.filter((l) => l.clip && l.align === "left").map((l) => l.text),
      ["薄荷", "海盐", "紫藤"],
    )
    assert.deepEqual(normal[2].clip, [16, 52, 268, 120])
    assert.equal(normal.at(-1).clip, null)
    const before = PNG.sync.read(readFileSync(image))
    const scrolled = capture("--wheel", "80,72,40", "--press", "80,72")
    assert.equal(scrolled[2].text, "海盐")
    assert.equal(scrolled.at(-2).text, "已选 · 海盐")
    const after = PNG.sync.read(readFileSync(image))
    const rows = (png, start, end) => png.data.subarray(start * png.width * 4, end * png.width * 4)
    assert.deepEqual(rows(before, 0, 52), rows(after, 0, 52))
    assert.deepEqual(rows(before, 172, 180), rows(after, 172, 180))
    assert.notDeepEqual(rows(before, 52, 92), rows(after, 52, 92))
    assert.deepEqual(capture("--dpi", "144", "--wheel", "80,72,40", "--press", "80,72"), scrolled)
    assert.equal(PNG.sync.read(readFileSync(image)).width, 450)
    const tiny = capture("--size", "80x80", "--keys", "Tab,End,Shift+Tab,Enter")
    assert.equal(tiny[0].text, "青柠")
    const end = capture("--keys", "Tab,End,Tab,Enter")
    assert.equal(end[2].text, "蜜桃")
    assert.equal(end.at(-2).text, "已选 · 蜜桃")
    const reverse = capture("--dpi", "192", "--keys", "Tab,PageDown,Home,ArrowDown,Shift+Tab,Space")
    assert.equal(reverse.at(-2).text, "已选 · 蜜桃")
    const focused = capture("--keys", "Tab,PageDown,PageUp")
    assert.equal(focused[1].text, "方向键翻动")
    assert.deepEqual(capture("--keys", "Tab,Escape"), normal)
    for (const [flag, value, pattern] of [
      ["--wheel", "80,30,40", /No onWheel/],
      ["--wheel", "80,72,-4097", /Invalid wheel/],
      ["--press", "80,180", /No onPress/],
      ["--keys", "Tab,Escape,Enter", /No keyboard target/],
      ["--keys", "A", /Unsupported navigation key/],
      ["--keys", Array(17).fill("Tab").join(","), /16 keys/],
    ])
      assert.throws(() => capture(flag, value), pattern)
  },
)
test(
  "narrow pulse preserves equal columns and explicit line breaks with two denied sources",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    const result = JSON.parse(
      cli(
        "capture",
        join(repo, "kong-plugin-sdk/examples/pulse"),
        "--size",
        "176x120",
        "--dpi",
        "192",
        "--deny",
        "cpu,gpu",
        "--out",
        join(dir, "narrow.png"),
      ),
    )
    const { labels, warnings } = result.layout
    assert.deepEqual(warnings, [])
    const denied = labels.filter((label) => label.text === "读取\n已关闭")
    assert.equal(denied.length, 2)
    assert.ok(denied.every((label) => label.lines === 2 && !label.trimmed))
    const widths = labels
      .filter((label) => ["CPU", "内存", "GPU"].includes(label.text))
      .map((label) => label.width)
    assert.equal(widths.length, 3)
    assert.ok(Math.max(...widths) - Math.min(...widths) <= 1)
    const restored = JSON.parse(
      cli(
        "capture",
        join(repo, "kong-plugin-sdk/examples/pulse"),
        "--size",
        "144x120",
        "--keys",
        "Tab,Enter,Space",
        "--out",
        join(dir, "restored.png"),
      ),
    )
    assert.equal(restored.layout.labels[1].text, "38%")
    assert.deepEqual(restored.layout.warnings, [])
  },
)
test(
  "one mounted widget tracks repeated viewport changes and keeps local state",
  { skip: !existsSync(host) },
  async () => {
    const pulse = join(repo, "kong-plugin-sdk/examples/pulse")
    const pack = await compile(
      pulse,
      JSON.parse(readFileSync(join(pulse, "manifest.json"), "utf8")),
    )
    const events = [
      ["mount", 400],
      ["click", 400],
      ["resize", 140],
      ["resize", 240],
      ["resize", 400],
    ]
    const frames = events.map(([event, width]) => ({
      event,
      width,
      height: 150,
      data: { cpu: 55, memory: 24, gpu: null },
    }))
    const result = spawnSync(host, [], {
      input: [pack, ...frames].map((v) => JSON.stringify(v)).join("\n") + "\n",
      timeout: 5000,
      encoding: "utf8",
      windowsHide: true,
    })
    assert.equal(result.status, 0, result.stderr)
    const data = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)[1])
    assert.deepEqual(
      data.map((ops) => ops.filter((op) => op[0] === 4).length),
      [0, 3, 3, 3, 3],
    )
    assert.deepEqual(
      data.map((ops) => ops.filter((op) => op[0] === 2).length),
      [4, 7, 3, 7, 7],
    )
  },
)
test(
  "native desktop preview captures a real PNG",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    const image = join(dir, "preview.png")
    cli("capture", dir, "--out", image)
    const { width, height, data } = PNG.sync.read(readFileSync(image))
    assert.equal(width, 240)
    assert.equal(height, 120)
    assert.ok(new Set(data).size > 5)
    const result = JSON.parse(cli("capture", dir, "--deny", "cpu", "--out", image))
    assert.deepEqual(result.denied, ["cpu"])
    assert.notDeepEqual(PNG.sync.read(readFileSync(image)).data, data)
    const pulse = join(repo, "kong-plugin-sdk/examples/pulse")
    cli("capture", pulse, "--out", image)
    const normal = PNG.sync.read(readFileSync(image))
    const pressed = JSON.parse(cli("capture", pulse, "--press", "75,118", "--out", image))
    assert.deepEqual(pressed.press, [75, 118])
    const after = PNG.sync.read(readFileSync(image))
    assert.notDeepEqual(normal.data, after.data)
    for (let y = 60; y < 175; y++) {
      const start = (400 * y + 155) * 4,
        end = (400 * y + 383) * 4
      assert.deepEqual(normal.data.subarray(start, end), after.data.subarray(start, end))
    }
  },
)
