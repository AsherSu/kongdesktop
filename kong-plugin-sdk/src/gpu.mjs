import { existsSync, lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
export const gpuFeatures = [
  "paint.gpuScene",
  "package.gpuResources",
  "gpu.materialGraph",
  "gpu.postprocess",
]
export function collectGpu(dir) {
  const path = join(dir, "gpu.json")
  if (!existsSync(path)) return
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > 25165824) throw Error("Expected regular gpu.json up to 24 MiB")
  // Preserve the exact UTF-8 payload for integrity, including floating point literals.
  return JSON.stringify(JSON.parse(readFileSync(path, "utf8")))
}
export function launchPackage(pack) {
  if (pack.web) {
    const { web, ...script } = pack
    return script
  }
  if (!pack.gpu) return pack
  const { gpu, ...script } = pack
  const { scenes } = JSON.parse(gpu)
  return {
    ...script,
    gpuCatalog: Object.fromEntries(Object.entries(scenes).map(([id, s]) => [id, s.uniforms])),
  }
}
export function validateGpu(pack) {
  const fail = () => {
    throw Error("Invalid GPU resources, capabilities or budget")
  }
  if (
    typeof pack.gpu !== "string" ||
    pack.manifest.kind !== "widget" ||
    !pack.integrity ||
    !gpuFeatures.every((f) => pack.manifest.requires?.includes(f))
  )
    fail()
  const { version, buffers, scenes, textures = {} } = JSON.parse(pack.gpu)
  if (version === 2 && !pack.manifest.requires.includes("gpu.modelScene")) fail()
  const entries = (x, n) => {
    if (
      !x ||
      typeof x !== "object" ||
      Array.isArray(x) ||
      Object.keys(x).length > n ||
      Object.keys(x).some((k) => !/^[a-z][a-z0-9_-]{0,47}$/.test(k))
    )
      fail()
    return Object.entries(x)
  }
  if (![1, 2].includes(version) || !entries(scenes, 8).length || !entries(buffers, 32).length)
    fail()
  let bytes = 0
  for (const [, s] of Object.entries(buffers)) {
    if (typeof s !== "string" || !s.length) fail()
    const data = Buffer.from(s, "base64")
    if (
      data.toString("base64") !== s ||
      (bytes += data.length) > (version === 2 ? 16777216 : 4194304)
    )
      fail()
  }
  for (const [, t] of entries(textures, 16)) {
    const data = Buffer.from(t.rgba ?? "", "base64")
    if (
      version !== 2 ||
      ![t.width, t.height].every((n) => Number.isInteger(n) && n > 0 && n <= 2048) ||
      data.toString("base64") !== t.rgba ||
      data.length !== t.width * t.height * 4 ||
      (bytes += data.length) > 16777216
    )
      fail()
  }
  for (const [, scene] of Object.entries(scenes)) {
    entries(scene.uniforms, version === 2 ? 256 : 16)
    if (!Array.isArray(scene.draws) || !scene.draws.length || scene.draws.length > 32) fail()
    for (const draw of scene.draws) {
      if (
        !Array.isArray(draw.vertex) ||
        !Array.isArray(draw.fragment) ||
        draw.fragment.length > 64 ||
        draw.vertex.length + draw.fragment.length > (version === 2 ? 512 : 256)
      )
        fail()
      if (
        version === 1 &&
        (Object.hasOwn(draw, "frames") ||
          Object.hasOwn(draw, "alphaCutoff") ||
          draw.vertex.some((n) => n[0] === "sampleAttr"))
      )
        fail()
      const frames = draw.frames ?? 1
      if (!Number.isInteger(frames) || frames < 1 || frames > 4096) fail()
    }
  }
  if (Buffer.byteLength(JSON.stringify(launchPackage(pack))) > 1048576) fail()
}
