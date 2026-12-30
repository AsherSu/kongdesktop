// Coordinates are local to the declared viewBox. Curves are flattened before
// crossing the process boundary. Rust independently validates every path.
function rgba(color) {
  if (typeof color !== "string" || !/^#(?:[a-f\d]{3}|[a-f\d]{6}|[a-f\d]{8})$/i.test(color))
    throw Error("Canvas colors require #RGB, #RRGGBB or #RRGGBBAA")
  let hex = color.slice(1)
  if (hex.length === 3)
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("")
  return "#" + (hex.length === 6 ? hex + "ff" : hex)
}
function paint(value) {
  if (typeof value === "string") return { color: rgba(value) }
  if (value?.type !== "linear") throw Error("Expected a canvas color or linear gradient")
  return {
    gradient: {
      start: value.start ?? [0, 0.5],
      end: value.end ?? [1, 0.5],
      linear: value.interpolation !== "srgb",
      stops: value.stops.map((s) => ({ offset: s.offset, color: rgba(s.color) })),
    },
  }
}
export function drawing(draw, viewBox, frame) {
  if (
    typeof draw !== "function" ||
    !Array.isArray(viewBox) ||
    viewBox.length !== 2 ||
    !viewBox.every((n) => Number.isFinite(n) && n >= 1 && n <= 2048)
  )
    throw Error("canvas requires draw and a viewBox with dimensions 1–2048")
  let matrix = [1, 0, 0, 1, 0, 0],
    clips = [],
    path = [],
    closed = [],
    current,
    active = true
  const stack = [],
    shapes = []
  const check = () => {
    if (!active) throw Error("Canvas context is only available inside draw")
  }
  const number = (n) => {
    if (!Number.isFinite(n) || Math.abs(n) > 65536) throw Error("Invalid canvas coordinate")
    return n
  }
  const point = (x, y) => {
    number(x)
    number(y)
    return [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]]
  }
  const add = (x, y) => {
    check()
    if (!current) throw Error("Call moveTo before adding a path segment")
    current.push(...point(x, y))
    if (path.reduce((n, p) => n + p.length, 0) > 2048)
      throw Error("Canvas path point budget exceeded")
  }
  const append = (fill, width = 0) => {
    check()
    if (width < 0 || width > 64 || !Number.isFinite(width))
      throw Error("Canvas stroke width must be 0–64")
    if (shapes.length >= 128) throw Error("Canvas supports at most 128 painted paths")
    shapes.push({
      paths: path.map((p) => [...p]),
      closed: [...closed],
      width,
      ...paint(fill),
      clips: clips.map((p) => p.map((points) => [...points])),
    })
  }
  const ctx = Object.freeze({
    width: viewBox[0],
    height: viewBox[1],
    beginPath() {
      check()
      path = []
      closed = []
      current = undefined
    },
    moveTo(x, y) {
      check()
      current = point(x, y)
      path.push(current)
      closed.push(false)
    },
    lineTo: add,
    closePath() {
      check()
      if (current) closed[closed.length - 1] = true
    },
    quadraticCurveTo(cx, cy, x, y) {
      check()
      if (!current) throw Error("Call moveTo before a curve")
      const [x0, y0] = current.slice(-2),
        [x1, y1] = point(cx, cy),
        [x2, y2] = point(x, y)
      for (let i = 1; i <= 16; i++) {
        const t = i / 16,
          u = 1 - t
        current.push(
          u * u * x0 + 2 * u * t * x1 + t * t * x2,
          u * u * y0 + 2 * u * t * y1 + t * t * y2,
        )
      }
    },
    bezierCurveTo(cx1, cy1, cx2, cy2, x, y) {
      check()
      if (!current) throw Error("Call moveTo before a curve")
      const [x0, y0] = current.slice(-2),
        [x1, y1] = point(cx1, cy1),
        [x2, y2] = point(cx2, cy2),
        [x3, y3] = point(x, y)
      for (let i = 1; i <= 24; i++) {
        const t = i / 24,
          u = 1 - t
        current.push(
          u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        )
      }
    },
    fill(color) {
      append(color)
    },
    stroke(color, width = 1) {
      if (width === 0) return
      append(color, width)
    },
    fillRect(x, y, w, h, color) {
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + w, y)
      ctx.lineTo(x + w, y + h)
      ctx.lineTo(x, y + h)
      ctx.closePath()
      ctx.fill(color)
    },
    fillCircle(x, y, r, color) {
      number(r)
      if (r < 0) throw Error("Negative circle radius")
      ctx.beginPath()
      for (let i = 0; i < 48; i++) {
        const a = (i * Math.PI) / 24
        ;(i ? ctx.lineTo : ctx.moveTo)(x + Math.cos(a) * r, y + Math.sin(a) * r)
      }
      ctx.closePath()
      ctx.fill(color)
    },
    save() {
      check()
      if (stack.length >= 8) throw Error("Canvas save depth exceeds 8")
      stack.push({ matrix: [...matrix], clips: [...clips] })
    },
    restore() {
      check()
      const state = stack.pop()
      if (!state) throw Error("Canvas restore without save")
      ;({ matrix, clips } = state)
    },
    transform(a, b, c, d, e, f) {
      check()
      ;[a, b, c, d, e, f].forEach(number)
      const [g, h, i, j, k, l] = matrix
      matrix = [
        g * a + i * b,
        h * a + j * b,
        g * c + i * d,
        h * c + j * d,
        g * e + i * f + k,
        h * e + j * f + l,
      ]
    },
    translate(x, y) {
      ctx.transform(1, 0, 0, 1, x, y)
    },
    scale(x, y = x) {
      ctx.transform(x, 0, 0, y, 0, 0)
    },
    rotate(radians) {
      ctx.transform(
        Math.cos(radians),
        Math.sin(radians),
        -Math.sin(radians),
        Math.cos(radians),
        0,
        0,
      )
    },
    clip() {
      check()
      if (clips.length >= 8) throw Error("Canvas clip depth exceeds 8")
      clips.push(path.map((p) => [...p]))
    },
  })
  try {
    draw(ctx, frame)
  } finally {
    active = false
  }
  if (stack.length) throw Error("Canvas save/restore calls must be balanced")
  return { viewBox, shapes }
}
