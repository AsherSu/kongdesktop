import { writeFileSync } from "node:fs"
import { graph, buffer } from "../../src/gpu-graph.mjs"
const vertices = [],
  indices = []
for (let z = 0; z <= 48; z++)
  for (let x = 0; x <= 80; x++) {
    vertices.push(x / 40 - 1, z / 24 - 1, 0, 1)
    if (x && z) {
      const k = z * 81 + x
      indices.push(k - 82, k - 81, k, k, k - 1, k - 82)
    }
  }
const g = graph(),
  { add, mul, sin, cos, vec, sw, mix } = g
const x = sw(g.attr(0), "x"),
  z = sw(g.attr(0), "y"),
  t = g.time()
const wave = mul(sin(add(add(mul(x, 6), mul(z, 3)), t)), cos(add(mul(z, 5), mul(t, 0.7))))
const y = add(mul(z, 0.42), mul(wave, g.uniform("amplitude")))
const color = mix(vec(0.04, 0.16, 0.66, 1), vec(0.17, 1, 0.88, 1), add(0.48, mul(wave, 0.55)))
const draw = {
  kind: "triangles",
  buffer: "grid",
  stride: 16,
  indices: "faces",
  indexType: "u16",
  depth: true,
  blend: "opaque",
  vertex: g.nodes,
  position: g.ref(vec(mul(x, 0.79), y, add(0.5, mul(z, 0.3)), add(1, mul(z, 0.16)))),
  color: g.ref(color),
  fragment: [["color"]],
  output: 0,
}
const main = {
  uniforms: { amplitude: { min: 0, max: 0.4, default: 0.13 } },
  draws: [draw],
  post: { bloom: [0, 0, 0, 0], exposure: 0 },
}
writeFileSync(
  new URL("gpu.json", import.meta.url),
  JSON.stringify({
    version: 1,
    buffers: { grid: buffer(vertices), faces: buffer(indices, "u16") },
    scenes: { main },
  }),
)
