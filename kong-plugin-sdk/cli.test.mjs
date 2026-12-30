import { integrity } from "./src/integrity.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { tmpdir } from "node:os"
import { join } from "node:path"

const cli = fileURLToPath(new URL("./cli.mjs", import.meta.url))
const bin =
  process.env.KONG_WIDGET_BIN ??
  fileURLToPath(new URL("../build-artifacts/native-rebuild/component-plugins", import.meta.url))
test(
  "local author lifecycle, rollback and approval for new data",
  { skip: !existsSync(join(bin, "KongPluginPreview.exe")) },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), "kong-plugin-test-"))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const run = (...args) =>
      spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", windowsHide: true })
    const ok = (...args) => {
      const r = run(...args)
      assert.equal(r.status, 0, r.stderr)
    }
    const id = "org.sample.performance"
    const project = join(dir, "project"),
      file = join(dir, "test.kong")
    const installed = join(dir, "Plugins", id + ".kong")
    const read = (path) => JSON.parse(readFileSync(path, "utf8"))
    ok("init", project, id)
    ok("pack", project, file)
    const pack = read(file)
    assert.equal(pack.manifest.apiVersion, 2)
    assert.equal(pack.manifest.entry, "widget.tsx")
    assert.deepEqual(pack.manifest.permissions, [])
    pack.manifest.permissions = ["system.cpu.read"]
    pack.integrity = integrity(pack)
    writeFileSync(file, JSON.stringify(pack))
    ok("install", file, dir)
    assert.equal(read(installed).manifest.id, id)
    pack.manifest.version = "1.1.0"
    pack.manifest.permissions.push("system.memory.read")
    pack.integrity = integrity(pack)
    writeFileSync(file, JSON.stringify(pack))
    assert.notEqual(run("install", file, dir).status, 0)
    ok("install", file, dir, "--allow-new-permissions")
    assert.equal(read(installed).manifest.version, "1.1.0")
    ok("rollback", id, dir)
    assert.equal(read(installed).manifest.version, "1.0.0")
    pack.manifest.id = "../evil"
    pack.integrity = integrity(pack)
    writeFileSync(file, JSON.stringify(pack))
    assert.notEqual(run("install", file, dir).status, 0)
    ok("uninstall", id, dir)
    assert.ok(!existsSync(installed))
  },
)

test("init creates one TSX project format and rejects obsolete package inputs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "kong-sdk-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", windowsHide: true })
  assert.equal(run("init", dir, "dev.test.widget").status, 0)
  const path = join(dir, "manifest.json")
  const manifest = JSON.parse(readFileSync(path))
  assert.equal(manifest.entry, "widget.tsx")
  assert.ok(!Object.hasOwn(manifest, "apiVersion"))
  assert.ok(existsSync(join(dir, "widget.tsx")))
  writeFileSync(path, JSON.stringify({ ...manifest, apiVersion: 1 }))
  assert.match(run("pack", dir, join(dir, "old.kong")).stderr, /Unsupported plugin apiVersion/)
})
