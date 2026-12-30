// A world owns its handles and event queue. No engine objects escape to a widget.
export function number(x, min = -1e4, max = 1e4) {
  if (!Number.isFinite(x) || x < min || x > max) throw Error("Invalid physics value")
  return x
}
export function vector(x, n, min = -1e4) {
  if (!Array.isArray(x) || x.length !== n) throw Error("Invalid physics vector")
  return Array.from(x, (v) => number(v, min))
}
export function physics(n, init, gravity) {
  const bodies = new Map(),
    ids = new Map(),
    links = new Set(),
    events = []
  let serial = 0
  const engine = init(vector(gravity, n), (type, a, b) => {
    if (ids.has(a) && ids.has(b) && events.length < 128)
      events.push({ type, a: ids.get(a), b: ids.get(b) })
  })
  function body(id) {
    if (!bodies.has(id)) throw Error("Unknown body")
    return bodies.get(id)
  }
  function unlink(link) {
    if (links.delete(link)) engine.unlink(link.joint)
  }
  return {
    add({ shape, position, size, mass = 1, sensor = false, restitution = 0, friction = 0.3 }) {
      if (bodies.size >= 64) throw Error("Body limit reached")
      if (shape !== "box" && shape !== (n === 2 ? "circle" : "sphere"))
        throw Error("Unsupported shape")
      const b = engine.add(
        vector(position, n),
        shape === "box" ? vector(size, n, 0.001) : number(size, 0.001),
        number(mass, 0),
        !!sensor,
        number(restitution, 0, 1),
        number(friction, 0, 1),
      )
      ids.set(b, ++serial)
      bodies.set(serial, b)
      return serial
    },
    remove(id) {
      const b = body(id)
      for (const link of links) if (link.a === id || link.b === id) unlink(link)
      engine.remove(b)
      bodies.delete(id)
      ids.delete(b)
    },
    distance(a, b, length) {
      if (links.size >= 64 || a === b) throw Error("Invalid joint or joint limit reached")
      const link = { a, b, joint: engine.distance(body(a), body(b), number(length, 0.001)) }
      links.add(link)
      return () => unlink(link)
    },
    read(id) {
      return engine.read(body(id))
    },
    impulse(id, v) {
      engine.impulse(body(id), vector(v, n))
    },
    velocity(id, v) {
      engine.velocity(body(id), vector(v, n))
    },
    ray(from, to) {
      const a = vector(from, n),
        b = vector(to, n)
      if (a.every((x, i) => x === b[i])) return null
      return ids.get(engine.ray(a, b)) ?? null
    },
    step(dt) {
      number(dt, 1e-6, 1)
      const count = Math.ceil(dt * 60)
      if (count > 8) throw Error("Use a fixed physics tick of at least 8 Hz")
      for (let i = 0; i < count; i++) engine.step(dt / count)
      return events.splice(0)
    },
  }
}
export function seededRandom(seed) {
  if (!Number.isInteger(seed)) throw Error("Expected integer seed")
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}
