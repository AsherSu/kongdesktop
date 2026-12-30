import test from "node:test"
import assert from "node:assert/strict"
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  existsSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { collectModules, validateModules, validateImports, validModulePath } from "./sources.mjs"
import { compile } from "./compile.mjs"
import { integrity } from "./integrity.mjs"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const bin =
  process.env.KONG_WIDGET_BIN ?? join(repo, "build-artifacts/native-rebuild/component-plugins")
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "kong-sources-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, "src"))
  const manifest = {
    apiVersion: 2,
    id: "dev.test.modules",
    name: "Modules",
    version: "1.0.0",
    kind: "widget",
    entry: "widget.tsx",
    permissions: ["system.cpu.read"],
  }
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest))
  writeFileSync(
    join(dir, "src/format.ts"),
    'export const format=(value:number|null)=>value===null?"—":Math.round(value)+"%"',
  )
  writeFileSync(
    join(dir, "src/meter.tsx"),
    `import {kong} from "@kong/widget"
    import {format} from "./format"
    export function Meter(){return <text>{format(kong.cpu.usage)}</text>}`,
  )
  writeFileSync(
    join(dir, "widget.tsx"),
    `import {widget} from "@kong/widget"
    import {Meter} from "./src/meter"
    export default widget({size:[120,80]},()=> <panel><Meter/></panel>)`,
  )
  return { dir, manifest }
}
test("source modules reject traversal, unsupported imports, oversized files and symlinks", async (t) => {
  const { dir } = setup(t),
    modules = collectModules(dir, 100)
  assert.equal(Object.keys(modules).length, 2)
  for (const path of [
    "src/../file.ts",
    "../secret.ts",
    "src/con.ts",
    "src/upper.TS",
    "src/file.json",
    "C:/file.ts",
  ])
    assert.equal(validModulePath(path), false, path)
  assert.throws(() => validateModules({ "src/a.ts": "x".repeat(16385) }), /budget/)
  assert.throws(
    () =>
      validateModules(
        Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`src/a${i}.ts`, ""])),
      ),
    /16/,
  )
  assert.throws(
    () =>
      validateModules(
        Object.fromEntries(
          Array.from({ length: 5 }, (_, i) => [`src/a${i}.ts`, "x".repeat(16000)]),
        ),
      ),
    /64 KiB/,
  )
  for (const text of [
    'import type {X} from "../../secret"',
    'import type {X} from "node:fs"',
    'export * from "untrusted-module"',
    'const x=import("./src/meter")',
    '/// <reference path="../secret.d.ts" />',
  ])
    await assert.rejects(validateImports({ "widget.tsx": text, ...modules }))
  const outside = join(dir, "outside")
  mkdirSync(outside)
  symlinkSync(outside, join(dir, "src/linked"), "junction")
  assert.throws(() => collectModules(dir, 100), /symlink/)
})
test("TSX modules bundle, typecheck and track permissions without executing project hooks", async (t) => {
  const { dir, manifest } = setup(t)
  const pack = await compile(dir, manifest)
  assert.equal(Object.keys(pack.modules).length, 2)
  assert.ok(pack.manifest.requires.includes("package.modules"))
  await assert.rejects(
    compile(dir, { ...manifest, permissions: [] }),
    /meter.tsx.*Missing manifest permission/,
  )
  writeFileSync(join(dir, "src/format.ts"), "export const format=(value:string)=>value")
  await assert.rejects(compile(dir, manifest), /TS2345/)
  writeFileSync(
    join(dir, "src/format.ts"),
    "export const format=(value:number|null)=>String(value)",
  )
  writeFileSync(
    join(dir, "src/meter.tsx"),
    `import {kong} from "@kong/widget"
    const fixed=kong.cpu.usage
    export function Meter(){return <text>{fixed}</text>}`,
  )
  await assert.rejects(compile(dir, manifest), /Read kong properties inside/)
})
test(
  "module source packages roundtrip through edit and native validation",
  {
    skip: !existsSync(join(bin, "KongPluginPreview.exe")),
  },
  (t) => {
    const { dir } = setup(t),
      file = join(dir, "module.kong"),
      copy = join(dir, "copy")
    function cli(...args) {
      const result = spawnSync(process.execPath, [join(repo, "kong-plugin-sdk/cli.mjs"), ...args], {
        encoding: "utf8",
        windowsHide: true,
      })
      assert.equal(result.status, 0, result.stderr)
      return result.stdout
    }
    cli("pack", dir, "--out", file)
    cli("edit", file, copy)
    for (const name of ["src/format.ts", "src/meter.tsx"])
      assert.equal(readFileSync(join(dir, name), "utf8"), readFileSync(join(copy, name), "utf8"))
    const report = JSON.parse(cli("capture", copy, "--out", join(dir, "preview.png")))
    assert.equal(report.layout.labels[0].text, "38%")
    const pack = JSON.parse(readFileSync(file, "utf8"))
    const verify = () =>
      spawnSync(join(bin, "KongPluginPreview.exe"), [file, "--verify"], {
        encoding: "utf8",
        windowsHide: true,
      })
    assert.equal(verify().status, 0)
    pack.modules["src/format.ts"] += " //changed"
    writeFileSync(file, JSON.stringify(pack))
    assert.notEqual(verify().status, 0)
    pack.modules["src/../escape.ts"] = ""
    pack.integrity = integrity(pack)
    writeFileSync(file, JSON.stringify(pack))
    assert.notEqual(verify().status, 0)
  },
)
