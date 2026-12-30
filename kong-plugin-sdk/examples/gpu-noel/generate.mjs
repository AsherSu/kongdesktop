// Run explicitly at authoring time. Geometry, projection, lighting and motion all live here.
import { writeFileSync } from "node:fs"
import { graph, buffer } from "../../src/gpu-graph.mjs"
let seed = 24122026
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
const noise = () => rand() + rand() + rand() - 1.5,
  tau = 2 * Math.PI
const palette = [
  [1, 0.17, 0.37],
  [1, 0.33, 0.52],
  [1, 0.44, 0.61],
  [1, 0.53, 0.29],
  [1, 0.72, 0.43],
  [1, 0.88, 0.79],
]
const buffers = {},
  draws = []
function material(name, data, shape, vertex, fragment, mode = "add") {
  const g = graph(),
    p = graph(),
    out = vertex(g),
    pixel = fragment(p)
  const desc = {
    kind: shape,
    buffer: name,
    stride: 48,
    blend: mode,
    depth: mode !== "add",
    vertex: g.nodes,
    position: g.ref(out.position),
    color: g.ref(out.color),
    fragment: p.nodes,
    output: p.ref(pixel),
  }
  if (shape === "points") {
    desc.size = g.ref(out.size)
    desc.maxSize = name === "halo" ? 160 : name === "sparkles" ? 52 : 16
  }
  buffers[name] = buffer(data)
  draws.push(desc)
}
function sprite(p) {
  const { mul, add, exp, dot, sw, vec } = p,
    uv = p.uv(),
    c = p.color(),
    r = dot(uv, uv)
  const falloff = add(exp(mul(-19, r)), mul(0.135, exp(mul(-4.4, r))))
  return vec(sw(c, "xyz"), mul(sw(c, "w"), falloff))
}
function flare(p) {
  const { abs, min, sw, exp, mul, add, vec } = p,
    u = abs(p.uv()),
    r = p.length(u),
    c = p.color()
  const arms = mul(exp(mul(-105, min(sw(u, "x"), sw(u, "y")))), p.pow(p.saturate(p.sub(1, r)), 2.8))
  return vec(sw(c, "xyz"), mul(sw(c, "w"), add(arms, mul(0.47, exp(mul(-12, r))))))
}
function project(g, x, y, z, hover = false) {
  const { div, mul, add, sub, vec, sw } = g,
    view = g.viewport(),
    pointer = g.pointer()
  const aspect = div(sw(view, "y"), sw(view, "x")),
    scale = g.min(1, div(1.25, aspect))
  const w = sub(1, mul(z, 0.19)),
    depth = mul(w, sub(0.5, mul(z, 0.42)))
  let xy = mul(vec(mul(x, aspect), sub(y, mul(0.145, z))), scale)
  if (hover) {
    const d = sub(div(xy, w), sw(pointer, "xy")),
      force = mul(sw(pointer, "z"), g.exp(mul(-68, g.dot(d, d))))
    xy = add(xy, mul(force, add(mul(d, 0.76), mul(vec(sw(d, "y"), g.sub(0, sw(d, "x"))), 0.4))))
  }
  return vec(xy, depth, w)
}
const foliage = [],
  glints = [],
  dust = [],
  rings = [],
  snow = [],
  meteor = [],
  jewels = []
const spread = (x, y, z, size, tint, alpha) => {
  const r = 0.645 * rand() ** 0.82,
    a = 9 * r + (tau * Math.floor(3 * rand())) / 3 + noise() * 0.54,
    b = noise() * 0.12
  return [
    x,
    y,
    z,
    size,
    ...tint,
    alpha,
    r * Math.cos(a) + b * 0.48,
    r * Math.sin(a) + b,
    b,
    tau * rand(),
  ]
}
// Curved boughs with uneven forks, hanging tips and sparse needles between the tiers.
const branches = []
for (let k = 0; k < 13; k++) {
  const t = (k + 0.7) / 13,
    n = 8 + k
  for (let j = 0; j < n; j++)
    branches.push({
      t,
      a: tau * (j / n + 0.376 * k) + noise() * 0.19,
      r: (0.024 + 0.55 * t) * (0.86 + rand() * 0.21),
      h: noise() * 0.04,
    })
}
for (let i = 0; i < 30000; i++) {
  const b = branches[Math.floor(branches.length * rand() ** 0.76)],
    { t } = b
  const u = 0.09 + 0.91 * rand() ** 0.48,
    s = rand() < 0.5 ? -1 : 1,
    fork = rand() ** 2
  const a = b.a + s * fork * (0.3 * (1 - u) + 0.04) + noise() * 0.063 + 0.12 * Math.sin(4 * u)
  const r = b.r * (u + 0.055 * noise()),
    x = r * Math.cos(a),
    z = r * Math.sin(a)
  const y =
    0.708 -
    1.35 * t +
    b.h +
    (0.085 + 0.175 * t) * ((1 - u) ** 1.38 - 0.34 * Math.sin(u * 2.93)) +
    0.032 * noise() -
    0.034 * fork
  const tint = palette[Math.floor(rand() ** 1.2 * 6)],
    size = 3.7 + rand() ** 3 * 7.6,
    alpha = 0.18 + rand() ** 2 * 0.8
  foliage.push(...spread(x, y, z, size, tint, alpha))
  if (i % 130 === 0)
    glints.push(...spread(x, y, z, 10 + rand() ** 3 * 36, [1.6, 1.23, 0.96], rand() * 0.8 + 0.23))
}
function canopy(g) {
  const { mul, add, sw, vec, mix, cos, sin } = g,
    a = g.attr(0),
    c = g.attr(1),
    d = g.attr(2),
    phase = sw(d, "w"),
    e = g.uniform("expansion")
  const t = g.time(),
    orbit = add(mul(t, 0.115), mul(e, add(4.1, mul(phase, 0.49))))
  const x = sw(a, "x"),
    z = sw(a, "z"),
    spin = add(mul(t, -0.13), mul(g.sub(1, e), orbit))
  const dx = sw(d, "x"),
    dy = sw(d, "y"),
    dz = sw(d, "z")
  const rx = mix(
    g.sub(mul(x, cos(orbit)), mul(z, sin(orbit))),
    g.sub(mul(dx, cos(spin)), mul(dy, sin(spin))),
    e,
  )
  const ry = mix(sw(a, "y"), add(mul(dx, sin(spin)), mul(dy, cos(spin))), e)
  const rz = mix(add(mul(x, sin(orbit)), mul(z, cos(orbit))), dz, e)
  const twinkle = add(0.77, mul(0.39, sin(add(mul(t, add(1.2, mul(phase, 0.42))), phase))))
  const front = g.saturate(add(0.64, mul(rz, 1.7))),
    gain = mul(twinkle, add(0.19, mul(0.85, front)))
  const rgb = mix(sw(c, "xyz"), mul(sw(c, "zyx"), vec(0.97, 0.85, 1.4)), mul(e, 0.58))
  return {
    position: project(g, rx, ry, rz, true),
    color: vec(mul(rgb, mul(gain, 1.48)), sw(c, "w")),
    size: mul(sw(a, "w"), add(0.9, mul(0.48, rz))),
  }
}
material("branches", foliage, "points", canopy, sprite)
material("sparkles", glints, "points", canopy, flare)
for (let i = 0; i < 4300; i++) {
  const fuzz = rand() < 0.25 ? 0.026 : 0.005
  dust.push(
    rand(),
    noise() * fuzz,
    noise() * fuzz,
    i % 2,
    1.65,
    1.89,
    2.46,
    0.44 + rand() * 0.55,
    4.1 + rand() ** 3 * 5.4,
    rand() * tau,
    0,
    0,
  )
}
material(
  "ribbons",
  dust,
  "points",
  (g) => {
    const { add, mul, sub, sw, sin, cos } = g,
      a = g.attr(0),
      t = g.time(),
      e = g.uniform("expansion")
    const v = g.frac(sub(sw(a, "x"), mul(t, 0.037))),
      angle = add(add(mul(v, 18.8), mul(sw(a, "w"), 3.14159)), mul(t, 0.115))
    const r = add(add(0.04, mul(v, 0.58)), sw(a, "y")),
      z = mul(r, sin(angle))
    const height = add(sub(0.682, mul(v, 1.34)), add(sw(a, "z"), mul(0.019, sin(mul(angle, 2)))))
    const shine = mul(
      add(0.64, mul(0.39, cos(add(sw(g.attr(2), "y"), mul(t, 3))))),
      g.saturate(add(0.7, mul(z, 2.4))),
    )
    return {
      position: project(g, mul(r, cos(angle)), height, z, true),
      color: mul(g.attr(1), mul(shine, sub(1, e))),
      size: sw(g.attr(2), "x"),
    }
  },
  sprite,
)
for (let i = 0; i < 2600; i++)
  rings.push(
    rand() * tau,
    (i % 2 ? 0.51 : 0.65) + noise() * (i % 5 ? 0.006 : 0.043),
    i % 2 ? 0.16 : -0.093,
    rand() ** 2 * 6 + 3.6,
    ...palette[i % 6],
    rand() * 0.74 + 0.17,
    noise() * 0.012,
    rand() * tau,
    0,
    0,
  )
material(
  "rings",
  rings,
  "points",
  (g) => {
    const { mul, add, sw } = g,
      a = g.attr(0),
      t = g.time(),
      angle = add(sw(a, "x"), mul(t, sw(a, "z"))),
      r = sw(a, "y")
    return {
      position: project(
        g,
        mul(g.cos(angle), r),
        add(-0.751, sw(g.attr(2), "x")),
        mul(r, g.sin(angle)),
      ),
      color: mul(g.attr(1), add(0.79, mul(0.38, g.sin(add(sw(g.attr(2), "y"), mul(t, 2)))))),
      size: sw(a, "w"),
    }
  },
  sprite,
)
for (let i = 0; i < 540; i++)
  snow.push(
    rand() * 1.93 - 0.965,
    rand(),
    rand() ** 3,
    rand() * tau,
    1,
    1.04,
    1.23,
    0.14 + rand() * 0.61,
    0,
    0,
    0,
    0,
  )
material(
  "snow",
  snow,
  "points",
  (g) => {
    const { mul, add, sub, sw, vec } = g,
      a = g.attr(0),
      t = g.time(),
      d = sw(a, "z"),
      y = sub(1, mul(2, g.frac(add(sw(a, "y"), mul(t, add(0.029, mul(0.054, d)))))))
    const x = add(sw(a, "x"), mul(0.045, g.sin(add(sw(a, "w"), mul(t, 0.75)))))
    return {
      position: vec(x, y, 0.45, 1),
      color: mul(g.attr(1), sub(1, g.smoothstep(0.8, 1, g.max(g.abs(x), g.abs(y))))),
      size: add(2.2, mul(d, 9.7)),
    }
  },
  sprite,
)
for (let i = 0; i < 72; i++) meteor.push(i / 72, 0, 0, 0, 1.1, 1.15, 1.5, 1 - i / 72, 0, 0, 0, 0)
material(
  "meteor",
  meteor,
  "points",
  (g) => {
    const { mul, sub, sw, vec } = g,
      d = sw(g.attr(0), "x"),
      t = sub(mul(14, g.frac(g.add(0.47, mul(0.078, g.time())))), mul(d, 0.36))
    return {
      position: vec(sub(1, mul(2, t)), sub(0.96, mul(t, 0.67)), 0.5, 1),
      color: mul(g.attr(1), g.saturate(mul(4, sub(1, t)))),
      size: sub(7, mul(d, 5)),
    }
  },
  sprite,
)
// Raised facets around a polygonal rim, with separate local offsets for the orbiting jewels.
function gem(center, r, outline, tint, star = false) {
  const vertex = (p, gain) =>
    jewels.push(...center, star ? 1 : 0, ...p.map((q) => q * r), 0, ...tint.map((c) => c * gain), 1)
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i],
      b = outline[(i + 1) % outline.length],
      light = (i % 2 ? 0.42 : 1.14) + 0.46 * (1 + a[1])
    vertex([0, 0, 0.58], light * 1.86)
    vertex([...a, 0], light * 0.66)
    vertex([...b, 0], light)
    vertex([0, 0, -0.58], 0.5)
    vertex([...b, 0], 0.65)
    vertex([...a, 0], 0.32)
  }
}
const polar = (n, fn) => Array.from({ length: n }, (_, k) => fn((k * tau) / n, k))
gem(
  [0, 0.804, 0],
  0.102,
  polar(10, (a, k) => [Math.sin(a) * (k % 2 ? 0.428 : 1), Math.cos(a) * (k % 2 ? 0.428 : 1)]),
  [1.9, 1.08, 0.39],
  true,
)
const heart = polar(24, (a) => [
  Math.sin(a) ** 3,
  (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16,
])
for (let i = 0; i < 46; i++) {
  const t = 0.145 + 0.832 * ((i + 0.5) / 46) ** 0.78,
    a = i * 2.39996,
    r = 0.03 + 0.546 * t,
    h = 0.69 - 1.35 * t
  const center = [r * Math.cos(a), h, r * Math.sin(a)],
    s = 0.021 + 0.016 * rand()
  switch ((i + Math.floor(i / 6)) % 4) {
    case 0:
      gem(center, s, heart, [1.55, 0.065, 0.24])
      break
    case 1:
      gem(
        center,
        s,
        [
          [0, 1.36],
          [0.72, 0.32],
          [0.68, -0.11],
          [0, -1.22],
          [-0.68, -0.11],
          [-0.72, 0.32],
        ],
        [0.69, 1.05, 1.67],
      )
      break
    case 2:
      for (const d of [-1, 1]) {
        gem(
          center,
          s,
          [
            [0, 0],
            [1.16 * d, 0.69],
            [1.32 * d, 0.15],
            [1.16 * d, -0.49],
          ],
          [1.4, 0.19, 0.35],
        )
        gem(
          center,
          s,
          [
            [0, 0],
            [0.81 * d, -1.05],
            [0.48 * d, -0.9],
            [0.29 * d, -1.21],
          ],
          [1.5, 0.26, 0.33],
        )
      }
      gem(
        center,
        s * 0.31,
        polar(8, (a) => [Math.cos(a), Math.sin(a)]),
        [2, 1.5, 0.68],
      )
      break
    default:
      gem(
        center,
        s,
        polar(16, (a) => [Math.cos(a), Math.sin(a)]),
        [1.23, 0.67, 0.37],
      )
      break
  }
}
material(
  "jewels",
  jewels,
  "triangles",
  (g) => {
    const { sw, mul, add, sub, vec, sin, cos } = g,
      a = g.attr(0),
      b = g.attr(1),
      t = g.time(),
      angle = mul(t, 0.115),
      star = sw(a, "w")
    const x = sub(mul(sw(a, "x"), cos(angle)), mul(sw(a, "z"), sin(angle))),
      z = add(mul(sw(a, "x"), sin(angle)), mul(sw(a, "z"), cos(angle)))
    const bob = mul(star, mul(0.012, sin(mul(t, 1.8)))),
      yaw = mul(0.48, sin(t))
    const dx = add(mul(sw(b, "x"), cos(yaw)), mul(sw(b, "z"), sin(yaw)))
    const opacity = mul(g.smoothstep(-0.13, 0.09, add(z, star)), sub(1, g.uniform("expansion")))
    return {
      position: project(g, add(x, dx), add(add(sw(a, "y"), sw(b, "y")), bob), add(z, sw(b, "z"))),
      color: vec(sw(g.attr(2), "xyz"), opacity),
    }
  },
  (p) => p.color(),
  "alpha",
)
const stars = []
for (let i = 0; i < 6; i++)
  stars.push(0, 0.804, 0, i < 2 ? 160 : 54, 2, 1.72, 1.21, 0.68, 0, 0, 0, 0)
material(
  "halo",
  stars,
  "points",
  (g) => {
    const { sw, mul, add, sub } = g,
      t = g.time()
    return {
      position: project(g, 0, add(0.804, mul(0.012, g.sin(mul(t, 1.8)))), 0),
      size: sw(g.attr(0), "w"),
      color: mul(
        g.attr(1),
        mul(add(0.87, mul(0.21, g.cos(mul(2.5, t)))), sub(1, g.uniform("expansion"))),
      ),
    }
  },
  flare,
)
const main = {
  uniforms: { expansion: { min: 0, max: 1, default: 0 } },
  draws,
  post: { bloom: [0.24, 0.31, 0.39, 0.41], exposure: 1.35 },
}
writeFileSync(
  new URL("gpu.json", import.meta.url),
  JSON.stringify({ version: 1, buffers, scenes: { main } }),
)
