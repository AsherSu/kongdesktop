import { writeFileSync, mkdirSync, readFileSync } from "node:fs"
import { join, resolve, dirname, extname, basename } from "node:path"
import { FBXLoader } from "three/addons/loaders/FBXLoader.js"
import {
  BoxGeometry,
  SphereGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  TorusGeometry,
} from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { OBJLoader } from "three/addons/loaders/OBJLoader.js"
import { PNG } from "pngjs"
import { graph, buffer } from "../src/gpu-graph.mjs"

const uniforms = {
  yaw: { min: -7, max: 7, default: 0 },
  zoom: { min: 0.2, max: 1.2, default: 1 },
  wave: { min: 0, max: 1, default: 0 },
  skin: { min: 0, max: 1, default: 0 },
  offset: { min: -1, max: 1, default: 0 },
  lift: { min: -1, max: 1, default: 0 },
}
function makeGraph() {
  const g = graph(),
    { add, mul, sub, sin, cos, vec, sw, uniform } = g
  const position = g.attr(0),
    color = g.attr(1),
    arm = sw(position, "w")
  const angle = mul(arm, mul(uniform("wave"), add(2.25, mul(0.36, sin(mul(g.time(), 12))))))
  const dx = sub(sw(position, "x"), 0.39),
    dy = sub(sw(position, "y"), 0.42)
  const x = add(0.39, sub(mul(dx, cos(angle)), mul(dy, sin(angle))))
  const y = add(0.42, add(mul(dx, sin(angle)), mul(dy, cos(angle)))),
    z = sw(position, "z")
  const gaze = mul(sw(g.pointer(), "z"), mul(sw(g.pointer(), "x"), 0.22))
  const yaw = add(uniform("yaw"), add(mul(sin(mul(g.time(), 0.75)), 0.13), gaze))
  const rx = add(mul(x, cos(yaw)), mul(z, sin(yaw))),
    rz = sub(mul(z, cos(yaw)), mul(x, sin(yaw)))
  const bob = mul(sin(mul(g.time(), 2.2)), 0.032),
    scale = uniform("zoom")
  const pos = vec(
    add(uniform("offset"), mul(rx, mul(0.39, scale))),
    add(uniform("lift"), add(-0.1, mul(add(y, bob), mul(0.52, scale)))),
    sub(0.5, mul(rz, 0.12)),
    1,
  )
  const rgb = sw(color, "xyz"),
    tint = g.mix(rgb, sw(color, "zxy"), mul(sw(color, "w"), uniform("skin")))
  return {
    vertex: g.nodes,
    position: g.ref(pos),
    color: g.ref(vec(tint, 1)),
    fragment: [["color"]],
    output: 0,
  }
}
// Bake a directional key light and a cool ambient fill into each vertex.
function addMesh(
  groups,
  geo,
  color,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
  arm = 0,
) {
  const c = geo.index ? geo.toNonIndexed() : geo.clone()
  c.scale(...scale)
  c.rotateX(rotation[0])
  c.rotateY(rotation[1])
  c.rotateZ(rotation[2])
  c.translate(...position)
  if (!c.attributes.normal) c.computeVertexNormals()
  const a = c.attributes.position,
    n = c.attributes.normal,
    out = groups.get(color) ?? []
  for (let i = 0; i < a.count; i++) {
    const light = 0.52 + 0.48 * Math.max(0, -0.46 * n.getX(i) + 0.74 * n.getY(i) + 0.49 * n.getZ(i))
    out.push(
      a.getX(i),
      a.getY(i),
      a.getZ(i),
      arm,
      ...[16, 8, 0].map((k) => (((color >> k) & 255) / 255) * light),
      color === 0x49cab7 || color === 0x91f0df ? 1 : 0,
    )
  }
  groups.set(color, out)
  c.dispose()
}
function createRobot() {
  const g = new Map()
  addMesh(
    g,
    new CapsuleGeometry(0.34, 0.52, 5, 12),
    0x49cab7,
    [0, 0, 0],
    [0, 0, 0],
    [1, 0.82, 0.72],
  )
  addMesh(g, new SphereGeometry(0.43, 16, 10), 0xe8fff2, [0, 0.86, 0], [0, 0, 0], [1, 0.88, 0.85])
  addMesh(
    g,
    new SphereGeometry(0.355, 14, 9),
    0x1d354d,
    [0, 0.86, 0.323],
    [0, 0, 0],
    [1, 0.49, 0.29],
  )
  for (const x of [-0.145, 0.145]) {
    addMesh(
      g,
      new SphereGeometry(0.073, 10, 7),
      0x84e9ed,
      [x, 0.9, 0.43],
      [0, 0, 0],
      [1, 0.95, 0.48],
    )
    addMesh(
      g,
      new SphereGeometry(0.027, 8, 6),
      0xe8fff2,
      [x - 0.016, 0.92, 0.46],
      [0, 0, 0],
      [1, 1, 0.45],
    )
  }
  addMesh(g, new CylinderGeometry(0.035, 0.09, 0.14, 8), 0x307890, [0, 1.25, 0])
  addMesh(g, new SphereGeometry(0.075, 9, 6), 0xffc56a, [0, 1.36, 0])
  addMesh(g, new BoxGeometry(0.46, 0.24, 0.105), 0x1d354d, [0, 0.2, 0.275])
  addMesh(g, new BoxGeometry(0.32, 0.075, 0.045), 0x84e9ed, [0, 0.22, 0.34])
  for (const x of [-0.39, 0.39]) {
    addMesh(g, new SphereGeometry(0.13, 9, 7), 0xffc56a, [x, 0.42, 0])
    addMesh(
      g,
      new CapsuleGeometry(0.105, 0.28, 3, 8),
      0x91f0df,
      [x * 1.18, 0.13, 0.01],
      [0, 0, x * 0.4],
      [1, 1, 1],
      x > 0 ? 1 : 0,
    )
    addMesh(
      g,
      new SphereGeometry(0.13, 9, 6),
      0xe8fff2,
      [x * 1.22, -0.09, 0.035],
      [0, 0, 0],
      [1, 1, 1],
      x > 0 ? 1 : 0,
    )
  }
  for (const x of [-0.19, 0.19]) {
    addMesh(g, new CapsuleGeometry(0.105, 0.25, 3, 8), 0xe8fff2, [x, -0.53, 0.01])
    addMesh(g, new BoxGeometry(0.25, 0.13, 0.36), 0x307890, [x, -0.76, 0.065])
    addMesh(g, new BoxGeometry(0.19, 0.06, 0.11), 0xffc56a, [x, -0.785, 0.23])
  }
  addMesh(g, new TorusGeometry(0.61, 0.025, 5, 32), 0x307890, [0, -0.88, 0], [1.43, 0, 0])
  addMesh(g, new TorusGeometry(0.43, 0.02, 5, 24), 0x307890, [0, -0.9, 0], [1.43, 0, 0])
  return g
}
// Load only a self-contained model. Never fetch URLs from untrusted asset metadata.
async function loadModel(file) {
  const bytes = readFileSync(file),
    ext = extname(file).toLowerCase(),
    groups = new Map()
  const array = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  let root
  if (ext === ".obj") root = new OBJLoader().parse(bytes.toString("utf8"))
  else if (ext === ".fbx") root = new FBXLoader().parse(array, "")
  else if (ext === ".glb" || ext === ".gltf") {
    const glb = ext === ".glb"
    const json = JSON.parse(
      glb ? bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString() : bytes.toString(),
    )
    if (
      json.buffers?.some(
        (b) => b.uri && !/^data:application\/(octet-stream|gltf-buffer);base64,/.test(b.uri),
      )
    )
      throw Error("Embed buffers before import")
    // Extract uncompressed geometry without requesting browser image decoders.
    for (const m of json.materials ?? []) {
      delete m.extensions
      delete m.normalTexture
      delete m.emissiveTexture
      delete m.occlusionTexture
      if (m.pbrMetallicRoughness) {
        delete m.pbrMetallicRoughness.baseColorTexture
        delete m.pbrMetallicRoughness.metallicRoughnessTexture
      }
    }
    if (glb) {
      const start = 20 + bytes.readUInt32LE(12)
      if (bytes.readUInt32LE(start + 4) !== 0x004e4942) throw Error("Missing GLB binary chunk")
      json.buffers[0].uri =
        "data:application/octet-stream;base64," +
        bytes.subarray(start + 8, start + 8 + bytes.readUInt32LE(start)).toString("base64")
    }
    globalThis.ProgressEvent ??= class extends Event {
      constructor(type, init) {
        super(type)
        Object.assign(this, init)
      }
    }
    const loader = new GLTFLoader()
    loader.manager.setURLModifier((url) => {
      if (!url.startsWith("data:")) throw Error("External model resource")
      return url
    })
    root = (await loader.parseAsync(JSON.stringify(json), "")).scene
  } else throw Error("Expected an OBJ, FBX, GLB or embedded glTF file")
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    if (!o.isMesh) return
    const mesh = o.geometry.clone().applyMatrix4(o.matrixWorld)
    addMesh(
      groups,
      mesh,
      (Array.isArray(o.material) ? o.material[0] : o.material)?.color?.getHex() ?? 0xffffff,
    )
  })
  return groups
}
function fit(vertices) {
  const lo = [Infinity, Infinity, Infinity],
    hi = lo.map((v) => -v)
  for (let i = 0; i < vertices.length; i += 8)
    for (let j = 0; j < 3; j++) {
      lo[j] = Math.min(lo[j], vertices[i + j])
      hi[j] = Math.max(hi[j], vertices[i + j])
    }
  const scale = 2.2 / Math.max(...hi.map((v, j) => v - lo[j]))
  for (let i = 0; i < vertices.length; i += 8)
    for (let j = 0; j < 3; j++)
      vertices[i + j] = (vertices[i + j] - (lo[j] + hi[j]) / 2) * scale + (j === 1 ? 0.25 : 0)
}
// The software fallback uses the same mesh, projection and depth order.
function rasterize(v) {
  const png = new PNG({ width: 480, height: 360 }),
    depth = new Float32Array(480 * 360).fill(-Infinity)
  const point = (i) => [240 + 93.6 * v[i], 198 - 93.6 * v[i + 1], v[i + 2]]
  for (let i = 0; i < v.length; i += 24) {
    const [x, y, z] = point(i),
      [a, b, c] = point(i + 8),
      [d, e, f] = point(i + 16)
    const det = (b - e) * (x - d) + (d - a) * (y - e)
    if (Math.abs(det) < 1e-8) continue
    for (
      let j = Math.max(0, Math.floor(Math.min(y, b, e)));
      j <= Math.min(359, Math.max(y, b, e));
      j++
    )
      for (
        let k = Math.max(0, Math.floor(Math.min(x, a, d)));
        k <= Math.min(479, Math.max(x, a, d));
        k++
      ) {
        const u = ((b - e) * (k - d) + (d - a) * (j - e)) / det,
          w = ((e - y) * (k - d) + (x - d) * (j - e)) / det,
          t = 1 - u - w
        const index = j * 480 + k,
          h = z * u + c * w + f * t
        if (Math.min(u, w, t) < -1e-6 || h < depth[index]) continue
        depth[index] = h
        for (let m = 0; m < 3; m++)
          png.data[index * 4 + m] = Math.round(
            255 * (u * v[i + 4 + m] + w * v[i + 12 + m] + t * v[i + 20 + m]),
          )
        png.data[index * 4 + 3] = 255
      }
  }
  return PNG.sync.write(png)
}
const [target, flag, file] = process.argv.slice(2)
if (!target || (flag && (flag !== "--import" || !file)))
  throw Error("Specify a project directory and optional --import model.glb")
const vertices = [...(file ? await loadModel(resolve(file)) : createRobot()).values()].flat()
if (!vertices.length || vertices.length % 24 || vertices.length * 4 > 4194304)
  throw Error("Expected complete triangles within the 4 MiB GPU budget")
if (file) fit(vertices)
const draw = {
  kind: "triangles",
  buffer: "model",
  stride: 32,
  depth: true,
  blend: "opaque",
  ...makeGraph(),
}
const gpu = {
  version: 1,
  buffers: { model: buffer(vertices) },
  scenes: { main: { uniforms, draws: [draw], post: { bloom: [0, 0, 0, 0], exposure: 0 } } },
}
const png = join(target, "assets", "robot.png")
mkdirSync(dirname(png), { recursive: true })
writeFileSync(png, rasterize(vertices))
writeFileSync(join(target, "gpu.json"), JSON.stringify(gpu))
writeFileSync(
  join(target, "model-info.json"),
  JSON.stringify(
    {
      source: file ? basename(file) : "Nori",
      license: file ? "user supplied" : "CC0-1.0",
      triangles: vertices.length / 24,
      materials: "baked base color",
      rigged: false,
    },
    null,
    2,
  ),
)
