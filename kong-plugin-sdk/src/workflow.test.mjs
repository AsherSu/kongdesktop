import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"
import { integrity, verifyIntegrity } from "./integrity.mjs"
import { develop } from "./dev.mjs"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const bin =
  process.env.KONG_WIDGET_BIN ?? join(repo, "build-artifacts/native-rebuild/component-plugins")
const native = existsSync(join(bin, "KongPluginPreview.exe"))
function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), "kong-workflow-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function run(...args) {
  return spawnSync(process.execPath, [join(repo, "kong-plugin-sdk/cli.mjs"), ...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 120000,
  })
}
function cli(...args) {
  const result = run(...args)
  assert.equal(result.status, 0, result.stderr)
  return args.includes("--json") ? JSON.stringify(JSON.parse(result.stdout).result) : result.stdout
}
test("integrity binds every source, resource and metadata field independently of property order", () => {
  const pack = {
    manifest: { id: "dev.test.hash", apiVersion: 2 },
    source: "你好\n",
    script: "const widget={}",
    size: [120, 120],
    license: "test",
    material: { fallback: "#123456ff", type: "none" },
    sourceInfo: { origins: [] },
    assets: { "assets/a.png": Buffer.from("bytes").toString("base64") },
  }
  pack.integrity = integrity(pack)
  verifyIntegrity(pack)
  const reordered = { ...pack, manifest: { apiVersion: 2, id: "dev.test.hash" } }
  verifyIntegrity(reordered)
  for (const key of [
    "source",
    "script",
    "license",
    "size",
    "manifest",
    "material",
    "sourceInfo",
    "assets",
  ]) {
    const copy = structuredClone(pack)
    if (typeof copy[key] === "string") copy[key] += "changed"
    else if (key === "size") copy.size[0]++
    else if (key === "assets")
      copy.assets["assets/a.png"] = Buffer.from("changed").toString("base64")
    else copy[key] = { changed: true }
    assert.throws(() => verifyIntegrity(copy), /integrity/)
  }
  const stripped = structuredClone(pack)
  delete stripped.integrity.sha256["LICENSE"]
  assert.throws(() => verifyIntegrity(stripped), /integrity/)
})
test(
  "remix preserves artwork, complete license and provenance while installation rejects damaged updates",
  { skip: !native },
  (t) => {
    const dir = directory(t),
      file = join(dir, "gallery.kong"),
      copy = join(dir, "copy"),
      remixed = join(dir, "remix.kong")
    cli("pack", join(repo, "kong-plugin-sdk/examples/gallery"), "--out", file)
    const original = JSON.parse(readFileSync(file, "utf8"))
    cli("remix", file, copy, "--id", "dev.test.remixed")
    assert.deepEqual(JSON.parse(readFileSync(join(copy, "source-info.json"), "utf8")).origins, [
      {
        id: original.manifest.id,
        name: original.manifest.name,
        version: original.manifest.version,
      },
    ])
    const completeLicense = "L".repeat(32768) + "\n" + original.license
    writeFileSync(join(copy, "LICENSE"), completeLicense)
    cli("pack", copy, "--out", remixed)
    const pack = JSON.parse(readFileSync(remixed, "utf8"))
    assert.equal(pack.manifest.id, "dev.test.remixed")
    assert.equal(pack.manifest.version, "1.0.0")
    assert.equal(pack.license, completeLicense)
    const edited = join(dir, "edited"),
      repacked = join(dir, "repacked.kong")
    cli("edit", remixed, edited)
    cli("pack", edited, "--out", repacked)
    assert.equal(JSON.parse(readFileSync(repacked, "utf8")).license, completeLicense)
    assert.deepEqual(pack.assets, original.assets)
    cli("install", remixed, dir)
    const installed = join(dir, "Plugins", pack.manifest.id + ".kong"),
      before = readFileSync(installed)
    const verify = () =>
      spawnSync(join(bin, "KongPluginPreview.exe"), [remixed, "--verify"], {
        encoding: "utf8",
        windowsHide: true,
      })
    for (const key of [
      "source",
      "script",
      "license",
      "manifest",
      "assets",
      "size",
      "material",
      "sourceInfo",
    ]) {
      const damaged = structuredClone(pack)
      if (key === "manifest") damaged.manifest.name += "changed"
      else if (key === "assets")
        damaged.assets[Object.keys(damaged.assets)[0]] = Object.values(damaged.assets)[1]
      else if (key === "size") damaged.size[0]++
      else if (key === "material") damaged.material = { type: "none", fallback: "#123456ff" }
      else if (key === "sourceInfo") damaged.sourceInfo.origins[0].name += "changed"
      else damaged[key] += "changed"
      writeFileSync(remixed, JSON.stringify(damaged))
      assert.notEqual(verify().status, 0, key)
      assert.notEqual(run("install", remixed, dir).status, 0, key)
      assert.deepEqual(readFileSync(installed), before)
    }
    // A valid digest cannot make a script with an unknown image pass native preflight.
    pack.manifest.version = "1.1.0"
    pack.script = pack.script.replaceAll("assets/mountains.png", "assets/missing.png")
    pack.integrity = integrity(pack)
    writeFileSync(remixed, JSON.stringify(pack))
    assert.notEqual(run("install", remixed, dir).status, 0)
    assert.deepEqual(readFileSync(installed), before)
  },
)
test(
  "matrix baseline comparison detects visual changes and profile exposes retained counters",
  { skip: !native },
  (t) => {
    const dir = directory(t),
      project = join(repo, "kong-plugin-sdk/examples/gallery"),
      scenarios = join(dir, "cases.json")
    writeFileSync(
      scenarios,
      JSON.stringify([{ name: "fixed", width: 240, height: 240, dpi: 96, background: "0b1220" }]),
    )
    const first = join(dir, "first"),
      second = join(dir, "second")
    cli("test", project, "--matrix", "--out", first, "--scenarios", scenarios)
    const report = JSON.parse(
      cli(
        "test",
        project,
        "--matrix",
        "--out",
        second,
        "--baseline",
        first,
        "--scenarios",
        scenarios,
      ),
    )
    assert.ok(report.pass)
    assert.equal(report.results[0].difference.changed, 0)
    writeFileSync(
      join(first, "fixed.png"),
      readFileSync(join(repo, "kong-plugin-sdk/examples/gallery/assets/island.png")),
    )
    assert.notEqual(
      run(
        "test",
        project,
        "--matrix",
        "--out",
        second,
        "--baseline",
        first,
        "--scenarios",
        scenarios,
      ).status,
      0,
    )
    const profile = JSON.parse(
      cli("profile", join(repo, "kong-plugin-sdk/examples/pulse"), "--frames", "3"),
    )
    assert.equal(profile.results.length, 4)
    for (const result of profile.results) {
      assert.equal(result.layouts, 0)
      if (result.mode === "data") assert.equal(result.requests, 3)
      else assert.equal(result.requests, 0)
      assert.equal(result.samples, ["static", "hidden"].includes(result.mode) ? 0 : 3)
    }
  },
)
test(
  "development rebuilds preserve the active preview on errors and stop their own process",
  { skip: !native, timeout: 30000 },
  async (t) => {
    const dir = directory(t),
      project = join(dir, "project"),
      fake = join(dir, "fake.mjs"),
      log = join(dir, "preview-pid.txt")
    cli("init", project, "dev.test.hot")
    writeFileSync(
      fake,
      `import {writeFileSync} from "node:fs";writeFileSync(${JSON.stringify(log)},String(process.pid));setInterval(()=>{},1000)`,
    )
    const stop = new AbortController(),
      errors = [],
      oldError = console.error
    console.error = (...args) => errors.push(args.join(" "))
    const active = develop(project, bin, {
      previewExecutable: process.execPath,
      previewArgs: [fake],
      stopSignal: stop.signal,
    })
    async function until(predicate) {
      const end = Date.now() + 12000
      while (!predicate()) {
        if (Date.now() > end) throw Error("Hot development timed out")
        await sleep(50)
      }
    }
    try {
      await until(() => existsSync(log))
      const first = readFileSync(log, "utf8"),
        source = join(project, "widget.tsx"),
        valid = readFileSync(source, "utf8")
      writeFileSync(source, "invalid TypeScript!")
      await until(() => errors.length > 0)
      assert.equal(readFileSync(log, "utf8"), first)
      assert.doesNotThrow(() => process.kill(Number(first), 0))
      writeFileSync(source, valid + "\n// rebuild")
      await until(() => readFileSync(log, "utf8") !== first)
      assert.throws(() => process.kill(Number(first), 0))
      const second = Number(readFileSync(log, "utf8"))
      stop.abort()
      await active
      assert.throws(() => process.kill(second, 0))
    } finally {
      stop.abort()
      await active
      console.error = oldError
    }
  },
)
