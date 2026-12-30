import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  realpathSync,
  lstatSync,
  renameSync,
} from "node:fs"
import { resolve, dirname, relative, extname, join, isAbsolute, basename } from "node:path"
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { OBJLoader } from "three/addons/loaders/OBJLoader.js"
import { FBXLoader } from "three/addons/loaders/FBXLoader.js"
import { PNG } from "pngjs"
import jpeg from "jpeg-js"
import { graph, buffer } from "../src/gpu-graph.mjs"

const MAX = 16 << 20
const check = (v, m) => {
  if (!v) throw Error(m)
}
const read = (file) => {
  check(lstatSync(file).isFile() && lstatSync(file).size <= 32 << 20, "Source file exceeds 32 MiB")
  return readFileSync(file)
}
function local(base, uri) {
  check(
    typeof uri === "string" && !/^[a-z]+:|^[/\\]|\\/i.test(uri),
    "Expected a local relative model resource",
  )
  const root = realpathSync(base),
    file = realpathSync(resolve(base, decodeURIComponent(uri))),
    rel = relative(root, file)
  check(
    rel && !rel.startsWith("..") && !isAbsolute(rel),
    "Model resource leaves its source directory",
  )
  return file
}
function resource(base, uri) {
  if (uri?.startsWith("data:")) {
    const match = /^data:[a-z0-9/+.-]+;base64,([a-z0-9+/=]+)$/i.exec(uri)
    check(match && match[1].length <= 45e6, "Invalid embedded resource")
    return Buffer.from(match[1], "base64")
  }
  return read(local(base, uri))
}
function image(bytes) {
  const png = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
  if (png) {
    check(
      bytes.readUInt32BE(16) <= 2048 && bytes.readUInt32BE(20) <= 2048,
      "Texture exceeds 2048 pixels",
    )
    const d = PNG.sync.read(bytes)
    return d
  }
  return jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 48 })
}
function texture(bytes) {
  const src = image(bytes),
    factor = Math.min(1, 1024 / Math.max(src.width, src.height)),
    width = Math.max(1, Math.round(src.width * factor)),
    height = Math.max(1, Math.round(src.height * factor))
  const rgba = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a =
        (Math.min(src.height - 1, Math.floor(y / factor)) * src.width +
          Math.min(src.width - 1, Math.floor(x / factor))) *
        4
      src.data.copy
        ? src.data.copy(rgba, (y * width + x) * 4, a, a + 4)
        : rgba.set(src.data.subarray(a, a + 4), (y * width + x) * 4)
    }
  return { width, height, rgba: rgba.toString("base64") }
}
async function load(file) {
  file = resolve(file)
  const base = dirname(file),
    bytes = read(file),
    ext = extname(file).toLowerCase(),
    textures = [],
    reports = []
  let root,
    clips = [],
    materials = []
  if (ext === ".glb" || ext === ".gltf") {
    let json, bin
    if (ext === ".glb") {
      check(
        bytes.length >= 20 &&
          bytes.toString("ascii", 0, 4) === "glTF" &&
          bytes.readUInt32LE(4) === 2 &&
          bytes.readUInt32LE(8) === bytes.length,
        "Invalid GLB header",
      )
      let off = 12
      while (off < bytes.length) {
        const n = bytes.readUInt32LE(off),
          kind = bytes.toString("ascii", off + 4, off + 8)
        check(off + 8 + n <= bytes.length && n % 4 === 0, "Invalid GLB chunk")
        const chunk = bytes.subarray(off + 8, off + 8 + n)
        if (kind === "JSON") json = JSON.parse(chunk.toString())
        else if (kind === "BIN\0") bin = chunk
        off += n + 8
      }
    } else json = JSON.parse(bytes.toString())
    check(json?.asset?.version === "2.0", "Expected glTF 2.0")
    const accepted = [
      "KHR_materials_unlit",
      "KHR_texture_transform",
      "KHR_mesh_quantization",
      "KHR_materials_emissive_strength",
    ]
    check(
      !(json.extensionsRequired ?? []).some((x) => !accepted.includes(x)),
      "Unsupported required extension " +
        (json.extensionsRequired ?? []).filter((x) => !accepted.includes(x)).join(", "),
    )
    check((json.buffers?.length ?? 0) <= 32, "Too many buffers")
    let sourceBytes = 0
    const bounded = (b) => {
      check(b && (sourceBytes += b.length) <= 32 << 20, "Source resources exceed 32 MiB")
      return b
    }
    const buffers = (json.buffers ?? []).map((b) => bounded(b.uri ? resource(base, b.uri) : bin))
    check(
      buffers.every(Boolean) && buffers.reduce((n, b) => n + b.length, 0) <= 32 << 20,
      "Missing buffers or source budget exceeded",
    )
    check(
      (json.images?.length ?? 0) <= 16 && (json.materials?.length ?? 0) <= 32,
      "Too many images or materials",
    )
    const images = (json.images ?? []).map((i) => {
      if (i.uri) return bounded(resource(base, i.uri))
      const view = json.bufferViews?.[i.bufferView]
      check(view && buffers[view.buffer], "Invalid image buffer view")
      const data = buffers[view.buffer]
      check((view.byteOffset ?? 0) + view.byteLength <= data.length, "Image view outside buffer")
      return data.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
    })
    const byImage = new Map()
    function getTexture(index) {
      if (!byImage.has(index)) {
        check(images[index], "Missing base color texture")
        byImage.set(index, textures.push(texture(images[index])) - 1)
      }
      return byImage.get(index)
    }
    for (let i = 0; i < (json.materials ?? []).length; i++) {
      const m = json.materials[i],
        p = m.pbrMetallicRoughness ?? {},
        info = p.baseColorTexture,
        tex = json.textures?.[info?.index],
        transform = info?.extensions?.KHR_texture_transform
      materials.push({
        name: m.name ?? "material-" + i,
        texture: tex ? getTexture(tex.source) : null,
        alpha: m.alphaMode ?? "OPAQUE",
        cutoff: m.alphaCutoff ?? 0.5,
        unlit: !!m.extensions?.KHR_materials_unlit,
        transform: transform ?? null,
        texCoord: transform?.texCoord ?? info?.texCoord ?? 0,
      })
      m.name = "kong_material_" + i
      delete m.normalTexture
      delete m.emissiveTexture
      delete m.occlusionTexture
      delete p.baseColorTexture
      delete p.metallicRoughnessTexture
      if (m.extensions && !m.extensions.KHR_materials_unlit)
        reports.push(
          "Material " +
            materials.at(-1).name +
            " uses base-color lighting. Advanced PBR extensions are omitted.",
        )
      m.extensions = m.extensions?.KHR_materials_unlit ? { KHR_materials_unlit: {} } : undefined
    }
    delete json.images
    delete json.textures
    delete json.samplers
    delete json.extensionsRequired
    for (let i = 0; i < buffers.length; i++)
      json.buffers[i] = {
        byteLength: buffers[i].length,
        uri: "data:application/octet-stream;base64," + buffers[i].toString("base64"),
      }
    globalThis.ProgressEvent ??= class extends Event {
      constructor(t, x) {
        super(t)
        Object.assign(this, x)
      }
    }
    const loader = new GLTFLoader(new T.LoadingManager())
    loader.manager.setURLModifier((url) => {
      check(url.startsWith("data:"), "Unexpected external URL")
      return url
    })
    const result = await loader.parseAsync(JSON.stringify(json), "")
    root = result.scene
    clips = result.animations
  } else if (ext === ".obj") {
    root = new OBJLoader().parse(bytes.toString())
    const mats = new Map()
    for (const match of bytes.toString().matchAll(/^mtllib\s+(.+)$/gm)) {
      const matFile = local(base, match[1].trim())
      let current
      for (const line of read(matFile).toString().split(/\r?\n/)) {
        const [key, ...args] = line.trim().split(/\s+/)
        if (key === "newmtl") {
          current = { name: args.join(" "), texture: null, alpha: "OPAQUE", cutoff: 0.5 }
          mats.set(current.name, current)
        }
        if (!current) continue
        if (key === "Kd") current.color = args.slice(0, 3).map(Number)
        if (key === "d") {
          current.opacity = Number(args[0])
          if (current.opacity < 1) current.alpha = "BLEND"
        }
        if (key === "map_Kd") {
          check(textures.length < 16, "Too many textures")
          current.texture =
            textures.push(texture(read(local(dirname(matFile), args.join(" "))))) - 1
        }
      }
    }
    root.traverse((o) => {
      if (!o.isMesh) return
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const info = mats.get(m.name)
        if (!info) continue
        if (info.color) m.color.setRGB(...info.color)
        m.opacity = info.opacity ?? 1
        m.userData.kong = info
      }
    })
  } else if (ext === ".fbx") {
    try {
      root = new FBXLoader().parse(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        "",
      )
      clips = root.animations ?? []
    } catch (e) {
      throw Error(
        "FBX conversion failed. Export a self-contained GLB for texture or unsupported FBX data. " +
          e.message,
      )
    }
    reports.push(
      "FBX constraints and proprietary materials require author verification after conversion.",
    )
  } else throw Error("Supported model formats are GLB, glTF, OBJ/MTL and FBX")
  check(textures.length <= 16, "Too many textures")
  root.updateMatrixWorld(true)
  const bounds = new T.Box3().setFromObject(root),
    center = bounds.getCenter(new T.Vector3()),
    size = bounds.getSize(new T.Vector3()),
    scale = 2 / Math.max(size.x, size.y, size.z, 1e-6)
  const meshes = []
  root.traverse((o) => {
    if (!o.isMesh) return
    check(!o.isInstancedMesh, "Expand source instances before import")
    const geo = o.geometry,
      mats = Array.isArray(o.material) ? o.material : [o.material],
      indices =
        geo.index?.array ?? Array.from({ length: geo.attributes.position.count }, (_, i) => i)
    const groups = geo.groups.length
      ? geo.groups
      : [{ start: 0, count: indices.length, materialIndex: 0 }]
    for (const group of groups) {
      check(group.count % 3 === 0, "Only triangle geometry is supported")
      const m = mats[group.materialIndex ?? 0],
        n = /^kong_material_(\d+)$/.exec(m.name),
        info = n
          ? materials[Number(n[1])]
          : (m.userData?.kong ?? {
              name: m.name,
              texture: null,
              alpha: m.opacity < 1 ? "BLEND" : "OPAQUE",
              cutoff: 0.5,
            })
      meshes.push({
        mesh: o,
        indices: Array.from(indices).slice(group.start, group.start + group.count),
        material: m,
        info,
        name: o.name || "part-" + meshes.length,
        positions: [],
      })
    }
  })
  check(meshes.length > 0 && meshes.length <= 32, "Expected 1–32 mesh parts")
  check(clips.length <= 24, "At most 24 clips")
  return { root, clips, textures, meshes, center, scale, reports }
}
function bakePose(asset) {
  asset.root.updateMatrixWorld(true)
  asset.root.traverse((o) => {
    if (o.isSkinnedMesh) o.skeleton.update()
  })
  for (const p of asset.meshes) {
    const geo = p.mesh.geometry,
      pos = new T.Vector3(),
      c = p.material.color,
      uv = geo.attributes[p.info.texCoord === 1 ? "uv1" : "uv"],
      color = geo.attributes.color
    for (let i = 0; i < p.indices.length; i += 3) {
      const vertices = p.indices.slice(i, i + 3).map((index) => {
        p.mesh.getVertexPosition(index, pos)
        return pos
          .clone()
          .applyMatrix4(p.mesh.matrixWorld)
          .sub(asset.center)
          .multiplyScalar(asset.scale)
      })
      const normal = vertices[1]
        .clone()
        .sub(vertices[0])
        .cross(vertices[2].clone().sub(vertices[0]))
        .normalize()
      for (let j = 0; j < 3; j++) {
        const index = p.indices[i + j],
          v = vertices[j]
        let u = uv?.getX(index) ?? 0,
          w = uv?.getY(index) ?? 0
        if (p.material.userData?.kong) w = 1 - w
        const tr = p.info.transform
        if (tr) {
          const angle = tr.rotation ?? 0,
            a = u * (tr.scale?.[0] ?? 1),
            b = w * (tr.scale?.[1] ?? 1)
          u = Math.cos(angle) * a - Math.sin(angle) * b + (tr.offset?.[0] ?? 0)
          w = Math.sin(angle) * a + Math.cos(angle) * b + (tr.offset?.[1] ?? 0)
        }
        p.positions.push(
          v.x,
          v.y,
          v.z,
          1,
          normal.x,
          normal.y,
          normal.z,
          0,
          u,
          w,
          0,
          0,
          c.r * (color?.getX(index) ?? 1),
          c.g * (color?.getY(index) ?? 1),
          c.b * (color?.getZ(index) ?? 1),
          p.info.alpha === "OPAQUE" ? 1 : (p.material.opacity ?? 1),
        )
      }
    }
  }
}
function shader(prefix, textureName, info) {
  const g = graph(),
    { add, sub, mul, div, sw, vec, sin, cos, uniform, sampleAttr } = g,
    u = (k) => uniform(prefix + k)
  const pose = (i) => g.mix(sampleAttr(i, u("frame")), sampleAttr(i, u("previous")), u("blend"))
  let p = sw(pose(0), "xyz"),
    n = sw(pose(1), "xyz")
  const rotate = (v, axis, angle) => {
    const x = sw(v, "x"),
      y = sw(v, "y"),
      z = sw(v, "z"),
      c = cos(angle),
      s = sin(angle)
    return axis === "x"
      ? vec(x, sub(mul(y, c), mul(z, s)), add(mul(y, s), mul(z, c)))
      : axis === "y"
        ? vec(add(mul(x, c), mul(z, s)), y, sub(mul(z, c), mul(x, s)))
        : vec(sub(mul(x, c), mul(y, s)), add(mul(x, s), mul(y, c)), z)
  }
  for (const axis of ["x", "y", "z"]) {
    p = rotate(p, axis, u("r" + axis))
    n = rotate(n, axis, u("r" + axis))
  }
  p = add(mul(p, u("scale")), vec(u("px"), u("py"), u("pz")))
  p = sub(p, vec(uniform("camera_x"), uniform("camera_y"), uniform("camera_z")))
  p = rotate(p, "y", mul(-1, uniform("camera_yaw")))
  p = rotate(p, "x", mul(-1, uniform("camera_pitch")))
  const z = sub(uniform("camera_distance"), sw(p, "z")),
    f = div(g.cos(div(uniform("camera_fov"), 2)), g.sin(div(uniform("camera_fov"), 2)))
  const perspective = vec(
    div(mul(sw(p, "x"), f), div(sw(g.viewport(), "x"), sw(g.viewport(), "y"))),
    mul(sw(p, "y"), f),
    sub(mul(z, 1.0001), 0.010001),
    z,
  )
  const ortho = vec(
    div(
      mul(sw(p, "x"), uniform("camera_ortho")),
      div(sw(g.viewport(), "x"), sw(g.viewport(), "y")),
    ),
    mul(sw(p, "y"), uniform("camera_ortho")),
    div(z, 100),
    1,
  )
  const position = g.mix(perspective, ortho, uniform("camera_orthographic"))
  let light = info.unlit
    ? 1
    : add(
        uniform("ambient"),
        mul(
          g.max(
            0,
            g.dot(n, g.normalize(vec(uniform("light_x"), uniform("light_y"), uniform("light_z")))),
          ),
          uniform("light_intensity"),
        ),
      )
  const color = g.attr(3),
    rgb = mul(sw(color, "xyz"), mul(vec(u("red"), u("green"), u("blue")), light))
  const col = vec(rgb, mul(sw(color, "w"), u("opacity"))),
    out = {
      vertex: g.nodes,
      position: g.ref(position),
      color: g.ref(col),
      uv: g.ref(sw(g.attr(2), "xy")),
    }
  const fgraph = graph(),
    tex = textureName ? fgraph.texture(textureName, fgraph.uv()) : fgraph.vec(1, 1, 1, 1)
  const tint = fgraph.color(),
    result =
      info.alpha === "OPAQUE"
        ? fgraph.vec(
            fgraph.mul(fgraph.sw(tint, "xyz"), fgraph.sw(tex, "xyz")),
            fgraph.sw(tint, "w"),
          )
        : fgraph.mul(tint, tex)
  return { ...out, fragment: fgraph.nodes, output: fgraph.ref(result) }
}
const range = (min, max, value) => ({ min, max, default: value })
export async function importScene(recipe) {
  check(
    recipe &&
      Array.isArray(recipe.models) &&
      recipe.models.length > 0 &&
      recipe.models.length <= 12,
    "Expected 1–12 scene models",
  )
  const gpu = {
      version: 2,
      buffers: {},
      textures: {},
      scenes: { main: { uniforms: {}, draws: [], post: { bloom: [0, 0, 0, 0], exposure: 0 } } },
      models: { main: { entities: {}, camera: {} } },
    },
    scene = gpu.scenes.main,
    u = scene.uniforms,
    catalog = gpu.models.main
  for (const [key, value] of Object.entries({
    camera_x: 0,
    camera_y: 0,
    camera_z: 0,
    camera_yaw: 0,
    camera_pitch: 0,
    camera_distance: 4,
    camera_fov: Math.PI / 4,
    camera_ortho: 0.7,
    camera_orthographic: 0,
    ambient: 0.4,
    light_x: -1,
    light_y: 2,
    light_z: 3,
    light_intensity: 0.8,
  }))
    u[key] = range(key === "camera_fov" ? 0.1 : -100, 100, value)
  let total = 0,
    number = 0
  const report = []
  for (const spec of recipe.models) {
    check(
      /^[a-z][a-z0-9_-]{0,31}$/.test(spec.id) && !catalog.entities[spec.id],
      "Expected unique model IDs",
    )
    const asset = await load(spec.file),
      prefix = "e" + number++ + "_",
      count = asset.meshes.reduce((n, p) => n + p.indices.length, 0),
      requested = recipe.sampleHz ?? 15
    check(requested >= 1 && requested <= 60 && Number.isInteger(requested), "sampleHz must be 1–60")
    const duration = asset.clips.reduce((n, c) => n + c.duration, 0),
      remaining = MAX - total - asset.textures.reduce((n, t) => n + t.width * t.height * 4, 0),
      hz = duration
        ? Math.min(
            requested,
            Math.floor((remaining / 64 / count - 1 - asset.clips.length) / duration),
          )
        : requested
    check(
      hz >= 1,
      "Model animations exceed the 16 MiB resource budget. Reduce mesh complexity or clip duration.",
    )
    const frameCount =
      1 + asset.clips.reduce((n, c) => n + Math.max(2, Math.ceil(c.duration * hz) + 1), 0)
    check(
      count > 0 && frameCount <= 4096 && frameCount * count * 64 <= remaining,
      "Too many animation frames or vertices",
    )
    const mixer = new T.AnimationMixer(asset.root),
      clips = {}
    bakePose(asset)
    let frame = 1
    for (let i = 0; i < asset.clips.length; i++) {
      const clip = asset.clips[i],
        name = clip.name || "clip-" + i,
        action = mixer.clipAction(clip)
      mixer.stopAllAction()
      check(
        clip.duration > 0 &&
          Number.isFinite(clip.duration) &&
          !Object.hasOwn(clips, name) &&
          name !== "__proto__",
        "Invalid clip name or duration",
      )
      action.clampWhenFinished = true
      action.reset().setLoop(T.LoopOnce, 1).play()
      const samples = Math.max(2, Math.ceil(clip.duration * hz) + 1),
        first = frame
      for (let j = 0; j < samples; j++) {
        mixer.setTime((j * clip.duration) / (samples - 1))
        bakePose(asset)
        frame++
      }
      clips[name] = { first, last: frame - 1, duration: clip.duration }
    }
    mixer.stopAllAction()
    mixer.uncacheRoot(asset.root)
    check(
      (spec.position ?? [0, 0, 0]).length === 3 &&
        (spec.position ?? []).every((v) => Number.isFinite(v) && Math.abs(v) <= 100) &&
        Number.isFinite(spec.scale ?? 1) &&
        (spec.scale ?? 1) > 0 &&
        (spec.scale ?? 1) <= 100,
      "Invalid model transform",
    )
    const textures = asset.textures.map((t, i) => {
      const name = prefix + "tex" + i
      gpu.textures[name] = t
      total += t.width * t.height * 4
      return name
    })
    const parts = []
    for (const [i, p] of asset.meshes.entries()) {
      const key = prefix + "mesh" + i,
        box = new T.Box3()
      for (let j = 0; j < p.positions.length; j += 16)
        box.expandByPoint(new T.Vector3(...p.positions.slice(j, j + 3)))
      parts.push({ name: p.name, min: box.min.toArray(), max: box.max.toArray() })
      gpu.buffers[key] = buffer(p.positions)
      total += p.positions.length * 4
      scene.draws.push({
        kind: "triangles",
        buffer: key,
        stride: 64,
        frames: frame,
        depth: true,
        blend: p.info.alpha === "BLEND" ? "alpha" : "opaque",
        alphaCutoff: p.info.alpha === "MASK" ? p.info.cutoff : 0.00001,
        ...shader(prefix, textures[p.info.texture], p.info),
      })
    }
    const defaults = {
      px: spec.position?.[0] ?? 0,
      py: spec.position?.[1] ?? 0,
      pz: spec.position?.[2] ?? 0,
      rx: 0,
      ry: 0,
      rz: 0,
      scale: spec.scale ?? 1,
      frame: 0,
      previous: 0,
      blend: 0,
      opacity: 1,
      red: 1,
      green: 1,
      blue: 1,
    }
    for (const [key, value] of Object.entries(defaults))
      u[prefix + key] = range(
        key === "frame" || key === "previous" ? 0 : -100,
        key === "frame" || key === "previous" ? Math.max(1, frame - 1) : 100,
        value,
      )
    catalog.entities[spec.id] = { prefix, clips, parts, defaults }
    report.push({
      id: spec.id,
      source: basename(spec.file),
      vertices: count,
      triangles: count / 3,
      frames: frame,
      sampleHz: hz,
      requestedHz: requested,
      clips: Object.keys(clips),
      warnings: asset.reports,
    })
  }
  check(
    scene.draws.length <= 32 && Object.keys(gpu.textures).length <= 16 && total <= MAX,
    "Scene resource budget exceeded",
  )
  scene.draws.sort((a, b) => Number(a.blend === "alpha") - Number(b.blend === "alpha"))
  return {
    gpu,
    report: {
      version: 1,
      bytes: total,
      models: report,
      animation: "offline sampled vertex poses with interpolation and clip crossfade",
    },
  }
}
export async function writeScene(project, recipe) {
  const result = await importScene(recipe)
  // Conversion completes before replacing the live project resources.
  mkdirSync(project, { recursive: true })
  for (const [name, value] of Object.entries({
    "gpu.json": result.gpu,
    "model-report.json": result.report,
  })) {
    const file = join(project, name),
      temporary = file + ".tmp"
    writeFileSync(temporary, JSON.stringify(value), { flag: "wx" })
    renameSync(temporary, file)
  }
  return result.report
}
