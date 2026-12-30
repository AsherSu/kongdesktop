import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { collectWebAssets, validateWebAssets } from "./web-assets.mjs"
import { integrity, verifyIntegrity } from "./integrity.mjs"
import { compile } from "./compile.mjs"
import { launchPackage } from "./gpu.mjs"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { runInNewContext } from "node:vm"

test("large web modules stay out of the QuickJS launch envelope", () => {
  const web = {
    "web/index.html": Buffer.from("<canvas></canvas>").toString("base64"),
    "web/three.js": Buffer.alloc(8 * 1024 * 1024, 32).toString("base64"),
  }
  validateWebAssets(web)
  const pack = { script: "test", web }
  assert.deepEqual(launchPackage(pack), { script: "test" })
  assert.equal(pack.web, web)
  assert.throws(() => validateWebAssets({ ...web, "web/three.js": "abcd!" }), /encoding/i)
  assert.throws(
    () =>
      validateWebAssets({
        ...web,
        "web/three.js": Buffer.alloc(8 * 1024 * 1024 + 1).toString("base64"),
      }),
    /size|encoding/i,
  )
})

test("web resources are bounded, local, integrity-covered and reject traversal and remote page loads", () => {
  const root = mkdtempSync(join(tmpdir(), "kong-web-assets-"))
  try {
    mkdirSync(join(root, "web"))
    writeFileSync(
      join(root, "web", "index.html"),
      '<meta charset="utf-8"><script type="module" src="./scene.js"></script>',
    )
    writeFileSync(join(root, "web", "scene.js"), "export const local = true")
    const web = collectWebAssets(root)
    assert.equal(Object.keys(web).length, 2)
    const pack = {
      manifest: { kind: "widget" },
      source: "",
      script: "",
      license: "",
      size: [120, 120],
      web,
    }
    pack.integrity = integrity(pack)
    assert.doesNotThrow(() => verifyIntegrity(pack))
    pack.web["web/scene.js"] = Buffer.from("changed").toString("base64")
    assert.throws(() => verifyIntegrity(pack), /integrity/i)
    assert.throws(
      () => validateWebAssets({ "web/../index.html": Buffer.from("x").toString("base64") }),
      /path/i,
    )
    assert.throws(
      () => validateWebAssets({ "web/Index.HTML": Buffer.from("x").toString("base64") }),
      /path/i,
    )
    assert.throws(
      () => validateWebAssets({ "web/nul.html": Buffer.from("x").toString("base64") }),
      /path/i,
    )
    assert.throws(
      () =>
        validateWebAssets({
          "web/index.html": Buffer.from(
            '<script src="https://example.test/a.js"></script>',
          ).toString("base64"),
        }),
      /remote/i,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("web resource collector rejects symlinks", (t) => {
  const root = mkdtempSync(join(tmpdir(), "kong-web-link-"))
  try {
    mkdirSync(join(root, "web"))
    mkdirSync(join(root, "external"))
    writeFileSync(join(root, "external", "index.html"), "x")
    try {
      symlinkSync(
        join(root, "external"),
        join(root, "web", "external"),
        process.platform === "win32" ? "junction" : "dir",
      )
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") {
        t.skip("symlink creation is unavailable")
        return
      }
      throw error
    }
    assert.throws(() => collectWebAssets(root), /symlinks/i)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// Opt in on a Windows desktop with WebView2 and a matching native build.
if (process.env.KONG_WIDGET_WEB_TEST === "1")
  test("native WebView2 renders Three.js and distinguishes fallback from live content", async (t) => {
    const root = mkdtempSync(join(tmpdir(), "kong-web-live-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const dir = fileURLToPath(new URL("../examples/three-webgl-probe/", import.meta.url))
    const pack = await compile(dir, JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")))
    function verify(flag, expected) {
      const file = join(root, "scene.kong")
      writeFileSync(file, JSON.stringify(pack))
      const result = spawnSync(
        join(process.env.KONG_WIDGET_BIN, "KongPluginPreview.exe"),
        [file, flag],
        { encoding: "utf8", timeout: 22000 },
      )
      assert.equal(result.status, expected, String(result.error ?? result.stderr))
      if (flag === "--verify-web" && expected === 0) assert.match(result.stdout, /web-scene-ready/)
    }
    verify("--verify-web", 0)
    pack.web["web/index.html"] = Buffer.from(
      '<script>chrome.webview.postMessage("kong.webScene.failed")</script>',
    ).toString("base64")
    verify("--verify", 3)
    delete pack.integrity
    pack.manifest.requires = pack.manifest.requires.filter((name) => name !== "package.integrity")
    verify("--verify", 3)
    pack.integrity = integrity(pack)
    verify("--verify", 0)
    verify("--verify-web", 7)
  })

test("webScene projects compile with local resources and advertise both runtime capabilities", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "kong-web-project-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, "web"))
  mkdirSync(join(root, "assets"))
  writeFileSync(
    join(root, "manifest.json"),
    JSON.stringify({
      id: "dev.example.web-scene",
      name: "Web Scene",
      version: "1.0.0",
      kind: "widget",
      entry: "widget.tsx",
      permissions: [],
    }),
  )
  writeFileSync(
    join(root, "widget.tsx"),
    'import {widget} from "@kong/widget"; export default widget({size:[160,120]},()=> <webScene source="web/index.html" fallbackImage="assets/fallback.png" fps={30}/>)',
  )
  writeFileSync(join(root, "web", "index.html"), '<canvas id="scene"></canvas>')
  const pack = await compile(root, JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")))
  assert.ok(pack.manifest.requires.includes("paint.webScene"))
  assert.ok(pack.manifest.requires.includes("package.webAssets"))
  assert.ok(!pack.manifest.requires.includes("paint.webSceneTransparent"))
  assert.ok(pack.web["web/index.html"])
  assert.doesNotThrow(() => verifyIntegrity(pack))
})

test("webScene accepts multi-disk data and bounds UTF-8 uniforms", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "kong-web-storage-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, "web"))
  mkdirSync(join(root, "assets"))
  const manifest = {
    apiVersion: 2,
    id: "dev.test.web-storage",
    name: "Storage",
    version: "1.0.0",
    kind: "widget",
    entry: "widget.tsx",
    permissions: ["system.storage.read"],
    requires: ["paint.webSceneTransparent"],
  }
  writeFileSync(
    join(root, "widget.tsx"),
    `import {widget,kong} from "@kong/widget"
    export default widget({size:[200,100]},()=> <webScene source="web/index.html"
      fallbackImage="assets/fallback.png" uniforms={{volumes:kong.storage.volumes??""}}/>)`,
  )
  writeFileSync(join(root, "web", "index.html"), "<canvas></canvas>")
  const pack = await compile(root, manifest)
  assert.ok(pack.manifest.requires.includes("paint.webSceneTransparent"))
  const app = runInNewContext(pack.script + "\nentry", { console }).default
  const drives = Array.from({ length: 26 }, (_, i) => ({
    name: String.fromCharCode(65 + i) + ":",
    totalBytes: 9007199254740991,
    freeBytes: 4503599627370495,
    availableBytes: 4503599627370495,
  }))
  const volumes = JSON.stringify(drives)
  assert.ok(volumes.length > 512 && volumes.length <= 4096)
  const base = { event: "mount", width: 200, height: 100, allowed: 1 << 10, time: 0, sampleTime: 1 }
  const frame = app.render({ ...base, data: { storage: volumes } })
  assert.equal(
    frame.patch.put.find(([, node]) => node.webScene)?.[1].webScene.uniforms.volumes,
    volumes,
  )
  assert.throws(
    () => app.render({ ...base, event: "update", data: { storage: "界".repeat(1366) } }),
    /Invalid WebGL scene descriptor/,
  )
  if (process.env.KONG_WIDGET_BIN) {
    const { allowed, ...hostFrame } = base
    const messages = [
      { hello: 1, apiVersion: 2, renderer: 1, allowed: 1 << 10 },
      launchPackage(pack),
      { ...hostFrame, data: { storage: null } },
      { ...hostFrame, event: "update", data: { storage: volumes } },
    ]
    const result = spawnSync(join(process.env.KONG_WIDGET_BIN, "KongPluginHost.exe"), [], {
      input: messages.map(JSON.stringify).join("\n") + "\n",
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    })
    assert.equal(result.status, 0, result.stderr)
    const update = JSON.parse(result.stdout.trim().split("\n")[2])
    assert.equal(
      update.patch.put.find(([, node]) => node.webScene)?.[1].webScene.uniforms.volumes,
      volumes,
    )
  }
})
