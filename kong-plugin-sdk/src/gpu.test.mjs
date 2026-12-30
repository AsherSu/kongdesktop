import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { compile } from "./compile.mjs"
import { gpuFeatures, launchPackage, validateGpu } from "./gpu.mjs"
import { graph, buffer } from "./gpu-graph.mjs"
import { integrity, verifyIntegrity } from "./integrity.mjs"
const dir = fileURLToPath(new URL("../examples/gpu-wave/", import.meta.url))
const make = () => compile(dir, JSON.parse(readFileSync(join(dir, "manifest.json"))))
test("graph handles cannot cross stages and numeric indices are bounded", () => {
  const a = graph(),
    b = graph()
  assert.throws(() => a.add(1, b.time()))
  assert.throws(() => a.ref(NaN))
  assert.throws(() => buffer([65536], "u16"))
  assert.equal(a.add(1, 2), a.add(1, 2))
})
test("GPU bytes are covered by integrity and kept out of the script handshake", async () => {
  const pack = await make()
  validateGpu(pack)
  verifyIntegrity(pack)
  assert.ok(gpuFeatures.every((f) => pack.manifest.requires.includes(f)))
  const launch = launchPackage(pack)
  assert.ok(!Object.hasOwn(launch, "gpu"))
  assert.deepEqual(launch.gpuCatalog.main.amplitude, { min: 0, max: 0.4, default: 0.13 })
  const data = JSON.parse(pack.gpu)
  assert.ok(!JSON.stringify(launch).includes(data.buffers.grid.slice(0, 128)))
  data.buffers.grid = "AAAA"
  pack.gpu = JSON.stringify(data)
  assert.throws(() => verifyIntegrity(pack), /integrity/)
  data.buffers.grid = "!"
  pack.gpu = JSON.stringify(data)
  assert.throws(() => validateGpu(pack), /GPU/)
})
const bin =
  process.env.KONG_WIDGET_BIN ||
  fileURLToPath(new URL("../../build-artifacts/native-rebuild/component-plugins", import.meta.url))
const preview = resolve(bin, "KongPluginPreview.exe")
test(
  "native preflight accepts indexed geometry and rejects invalid resources even after rehashing",
  { skip: !existsSync(preview) },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), "kong-gpu-")),
      file = join(temp, "test.kong")
    t.after(() => rmSync(temp, { recursive: true, force: true }))
    const pack = await make(),
      original = pack.gpu
    function verify(mutate) {
      const data = JSON.parse(original),
        draw = data.scenes.main.draws[0]
      mutate(draw, data)
      pack.gpu = JSON.stringify(data)
      pack.integrity = integrity(pack)
      writeFileSync(file, JSON.stringify(pack))
      return spawnSync(preview, [file, "--verify"], { timeout: 10000, windowsHide: true }).status
    }
    assert.equal(
      verify(() => {}),
      0,
    )
    for (const mutate of [
      (d) => (d.stride = 12),
      (d) => (d.position = 255),
      (d) => (d.vertex[0] = ["add", 0, 0]),
      (d) => (d.vertex[0] = ["raw", "x"]),
      (d) => (d.fragment = [["attr", 0]]),
      (d) => d.vertex.push(...Array(257).fill(["time"])),
      (d, data) => (data.buffers.faces = buffer([0, 1, 65535], "u16")),
      (d, data) => (data.buffers.grid = Buffer.alloc(48, 255).toString("base64")),
      (d, data) => (data.scenes.main.draws = Array(33).fill(d)),
    ])
      assert.equal(verify(mutate), 3)
  },
)
