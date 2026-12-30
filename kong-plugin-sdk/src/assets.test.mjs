import { test } from "node:test"
import assert from "node:assert/strict"
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  existsSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { PNG } from "pngjs"
import { collectAssets, validateAssets } from "./assets.mjs"
import { compile } from "./compile.mjs"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const bin =
  process.env.KONG_WIDGET_BIN ?? join(repo, "build-artifacts/native-rebuild/component-plugins")
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "kong-assets-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, "assets"))
  const image = new PNG({ width: 40, height: 20 })
  for (let y = 0; y < 20; y++)
    for (let x = 0; x < 40; x++)
      image.data.set(
        x < 10 ? [255, 0, 0, 255] : x >= 30 ? [0, 0, 255, 255] : [0, 255, 0, 128],
        (y * 40 + x) * 4,
      )
  const bytes = PNG.sync.write(image)
  writeFileSync(join(dir, "assets/test.png"), bytes)
  const manifest = {
    apiVersion: 2,
    id: "dev.test.assets",
    name: "Images",
    kind: "widget",
    entry: "widget.tsx",
    version: "1.0.0",
    permissions: [],
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest))
  writeFileSync(
    join(dir, "widget.tsx"),
    `import {widget,useState} from "@kong/widget"
    export default widget({size:[120,120]},()=>{
      const [mode,setMode]=useState(0)
      return <grid columns={["1fr"]} rows={["1fr"]} class="bg-[#000000]">
        <image src="assets/test.png" fit={mode===0?"contain":mode===1?"cover":"stretch"}
          onPress={()=>setMode(v=>(v+1)%3)} />
      </grid>
    })`,
  )
  return { dir, manifest, bytes }
}
function command(...args) {
  return spawnSync(process.execPath, [join(repo, "kong-plugin-sdk/cli.mjs"), ...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 15000,
  })
}
function cli(...args) {
  const result = command(...args)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}
test("asset validation rejects traversal, corrupt images, excessive dimensions and symlinks", (t) => {
  const { dir, bytes } = setup(t)
  const base = bytes.toString("base64")
  assert.equal(collectAssets(dir)["assets/test.png"], base)
  for (const path of [
    "assets/../test.png",
    "assets/con.png",
    "assets/CON.png",
    "assets/a.png/b.png",
    "assets//test.png",
    "C:/test.png",
    "https://example/test.png",
  ])
    assert.throws(() => validateAssets({ [path]: base }), /asset path/)
  assert.throws(() => validateAssets({ "assets/test.png": base + "\n" }), /base64/)
  const corrupt = Buffer.from(bytes)
  corrupt[29] ^= 1
  assert.throws(() => validateAssets({ "assets/test.png": corrupt.toString("base64") }))
  const huge = Buffer.from(bytes)
  huge.writeUInt32BE(1025, 16)
  assert.throws(() => validateAssets({ "assets/test.png": huge.toString("base64") }), /budget/)
  assert.throws(
    () =>
      validateAssets(
        Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`assets/test${i}.png`, base])),
      ),
    /8 PNG/,
  )
  writeFileSync(join(dir, "assets/unsupported.jpg"), bytes)
  assert.throws(() => collectAssets(dir), /Unsupported asset/)
  rmSync(join(dir, "assets/unsupported.jpg"))
  const outside = join(dir, "outside")
  mkdirSync(outside)
  symlinkSync(outside, join(dir, "assets/link"), "junction")
  assert.throws(() => collectAssets(dir), /symlink/)
})
test("pack and edit preserve PNG bytes and reject unknown resources at runtime", async (t) => {
  const { dir, manifest, bytes } = setup(t)
  const file = join(dir, "demo.kong"),
    copy = join(dir, "copy")
  cli("pack", dir, "--out", file)
  cli("edit", file, copy)
  assert.deepEqual(readFileSync(join(copy, "assets/test.png")), bytes)
  const first = await compile(dir, manifest),
    second = await compile(copy, manifest)
  assert.deepEqual(first.assets, second.assets)
  const host = join(bin, "KongPluginHost.exe")
  if (!existsSync(host)) return
  for (const asset of [
    undefined,
    { "assets/test.png": bytes.subarray(0, 35).toString("base64") },
  ]) {
    const pack = { ...first }
    if (asset) pack.assets = asset
    else delete pack.assets
    const r = spawnSync(host, [], {
      input:
        [pack, { event: "mount", width: 120, height: 120, data: {} }]
          .map(JSON.stringify)
          .join("\n") + "\n",
      encoding: "utf8",
      windowsHide: true,
      timeout: 5000,
    })
    assert.notEqual(r.status, 0)
    assert.match(r.stderr, /missing packaged image|PNG/)
  }
})
test(
  "native image contain, cover, stretch, alpha and grid clicks agree at multiple DPI",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const { dir } = setup(t)
    const image = join(dir, "capture.png")
    for (const dpi of [96, 144, 192]) {
      const sample = (x, y) => {
        const png = PNG.sync.read(readFileSync(image))
        const i = (Math.round((y * dpi) / 96) * png.width + Math.round((x * dpi) / 96)) * 4
        return [...png.data.subarray(i, i + 4)]
      }
      const capture = (...args) =>
        JSON.parse(cli("capture", dir, "--out", image, "--dpi", String(dpi), ...args))
      capture()
      assert.deepEqual(sample(15, 15), [0, 0, 0, 255])
      assert.deepEqual(sample(15, 60), [255, 0, 0, 255])
      assert.deepEqual(sample(60, 60), [0, 128, 0, 255])
      capture("--press", "60,60")
      assert.deepEqual(sample(15, 15), [0, 128, 0, 255])
      capture("--keys", "Tab,Enter,Enter")
      assert.deepEqual(sample(15, 15), [255, 0, 0, 255])
      assert.deepEqual(sample(105, 15), [0, 0, 255, 255])
    }
  },
)

test("particle layers negotiate the capability, keep a software fallback and avoid JS frame ticks", async (t) => {
  const { dir, manifest } = setup(t)
  const source = (count) => `import {widget} from "@kong/widget"
    export default widget({size:[120,120]},()=> <particles preset="winterTree.v1"
      count={${count}} snowCount={1070} dragRotate fallbackImage="assets/test.png"/>)`
  writeFileSync(join(dir, "widget.tsx"), source(41936))
  const pack = await compile(dir, manifest)
  assert.ok(pack.manifest.requires.includes("paint.particles"))
  const host = join(bin, "KongPluginHost.exe")
  if (!existsSync(host)) return
  const lines = [
    { hello: 1, apiVersion: 2, allowed: 0, renderer: 2 },
    pack,
    { event: "mount", width: 120, height: 120, time: 0, data: {} },
  ]
  const result = spawnSync(host, [], {
    input: lines.map((x) => JSON.stringify(x)).join("\n") + "\n",
    encoding: "utf8",
    windowsHide: true,
    timeout: 10000,
  })
  assert.equal(result.status, 0, result.stderr)
  const [, frame] = result.stdout.trim().split("\n").map(JSON.parse)
  assert.equal(frame.frameRate, 0)
  assert.equal(frame.patch.put[0][1].particles.count, 41936)
  assert.equal(frame.patch.put[0][1].particles.dragRotate, true)
  assert.equal(frame.patch.put[0][1].particles.fallbackImage, "assets/test.png")
  const output = join(dir, "fallback.png")
  cli("capture", dir, "--out", output)
  assert.equal(PNG.sync.read(readFileSync(output)).width, 120)
  writeFileSync(join(dir, "widget.tsx"), source(65536))
  assert.notEqual(command("check", dir).status, 0)
})
