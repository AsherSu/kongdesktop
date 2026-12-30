// Rotation order is identical to the generated vertex shader. Invert it for picking.
function rotate(v, i, j, a) {
  const c = Math.cos(a),
    s = Math.sin(a),
    x = v[i],
    y = v[j]
  v[i] = c * x - s * y
  v[j] = s * x + c * y
  return v
}
function intersect(o, d, box) {
  let near = 0,
    far = Infinity
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < box.min[i] || o[i] > box.max[i]) return
      continue
    }
    const a = (box.min[i] - o[i]) / d[i],
      b = (box.max[i] - o[i]) / d[i]
    near = Math.max(near, Math.min(a, b))
    far = Math.min(far, Math.max(a, b))
    if (near > far) return
  }
  return near
}
function finite(x, min = -100, max = 100) {
  if (!Number.isFinite(x) || x < min || x > max) throw Error("Scene parameter out of range")
  return x
}
function entity({ defaults, clips, parts, prefix }) {
  const values = { ...defaults }
  let active = null,
    elapsed = 0,
    fade = 0,
    remaining = 0,
    paused = false,
    speed = 1,
    loop = true
  const sample = () => {
    values.frame = active
      ? active.first + ((active.last - active.first) * elapsed) / active.duration
      : 0
  }
  return {
    prefix,
    parts,
    values,
    clips: Object.keys(clips),
    get playing() {
      return !!active && !paused
    },
    get time() {
      return elapsed
    },
    set(patch) {
      for (const [k, v] of Object.entries(patch)) {
        if (
          ![
            "px",
            "py",
            "pz",
            "rx",
            "ry",
            "rz",
            "scale",
            "red",
            "green",
            "blue",
            "opacity",
          ].includes(k)
        )
          throw Error("Unknown transform or color " + k)
        finite(v, k === "scale" ? 0.0001 : k === "opacity" ? 0 : -100, k === "opacity" ? 1 : 100)
      }
      Object.assign(values, patch)
    },
    play(name, options = {}) {
      if (!Object.prototype.hasOwnProperty.call(clips, name))
        throw Error("Unknown animation " + name)
      fade = finite(options.fade ?? 0, 0, 60)
      remaining = fade
      speed = finite(options.speed ?? 1, 0, 16)
      loop = options.loop ?? true
      values.previous = values.frame
      values.blend = fade ? 1 : 0
      active = clips[name]
      paused = false
      elapsed = 0
      sample()
    },
    pause(value = true) {
      paused = value
    },
    speed(value) {
      speed = finite(value, 0, 16)
    },
    seek(seconds) {
      if (active) {
        elapsed = finite(seconds, 0, active.duration)
        sample()
      }
    },
    stop() {
      active = null
      elapsed = remaining = values.blend = values.frame = values.previous = 0
    },
    step(dt) {
      if (!active || paused) return
      elapsed += dt * speed
      if (loop) elapsed %= active.duration
      else if (elapsed >= active.duration) {
        elapsed = active.duration
        paused = true
        remaining = 0
      }
      remaining = Math.max(0, remaining - dt)
      values.blend = fade ? remaining / fade : 0
      sample()
    },
  }
}
export function createScene(source = "main", catalog = __KONG_SCENES__) {
  const model = catalog[source]
  if (!model?.entities) throw Error("No model catalog for " + source + ". Run import-model first.")
  const objects = new Map(Object.entries(model.entities).map(([id, spec]) => [id, entity(spec)]))
  const camera = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    distance: 4,
    fov: Math.PI / 4,
    ortho: 0.7,
    orthographic: false,
  }
  const light = { ambient: 0.4, x: -1, y: 2, z: 3, intensity: 0.8 }
  return {
    camera,
    light,
    ids: [...objects.keys()],
    entity(id) {
      if (!objects.has(id)) throw Error("Unknown entity " + id)
      return objects.get(id)
    },
    step(dt) {
      finite(dt, 0, 1)
      for (const obj of objects.values()) obj.step(dt)
    },
    get props() {
      const uniforms = {
        ambient: finite(light.ambient, 0),
        light_x: finite(light.x),
        light_y: finite(light.y),
        light_z: finite(light.z),
        light_intensity: finite(light.intensity, 0),
      }
      if (!(light.x || light.y || light.z)) throw Error("Expected nonzero light direction")
      finite(camera.fov, 0.1, 3.1)
      finite(camera.distance, 0.01)
      finite(camera.ortho, 0.001)
      for (const [k, v] of Object.entries(camera)) uniforms["camera_" + k] = finite(+v)
      for (const obj of objects.values())
        for (const [k, v] of Object.entries(obj.values)) uniforms[obj.prefix + k] = v
      return { source, uniforms }
    },
    pick(x, y, width, height) {
      if (!(width > 0 && height > 0 && x >= 0 && x <= width && y >= 0 && y <= height)) return null
      const c = camera,
        k = c.orthographic ? 1 / c.ortho : Math.tan(c.fov / 2),
        u = ((2 * x - width) / height) * k,
        v = (1 - (2 * y) / height) * k
      const world = (p) => rotate(rotate(p, 1, 2, c.pitch), 2, 0, c.yaw)
      const eye = world([c.orthographic ? u : 0, c.orthographic ? v : 0, c.distance]).map(
        (a, i) => a + [c.x, c.y, c.z][i],
      )
      const ray = world(c.orthographic ? [0, 0, -1] : [u, v, -1])
      let hit = null
      for (const [id, obj] of objects) {
        const { px, py, pz, rx, ry, rz, opacity, scale } = obj.values
        if (opacity <= 0) continue
        const local = (p) =>
          rotate(rotate(rotate(p, 0, 1, -rz), 2, 0, -ry), 1, 2, -rx).map((a) => a / scale)
        const origin = local(eye.map((a, i) => a - [px, py, pz][i])),
          dir = local([...ray])
        for (const box of obj.parts) {
          const depth = intersect(origin, dir, box)
          if (depth !== undefined && depth <= 100 && (!hit || depth < hit.depth))
            hit = { id, part: box.name, depth }
        }
      }
      return hit
    },
  }
}
