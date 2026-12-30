// Small deterministic helpers shared by script-driven games and pets.
export function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}
export function stepBody(body, dt, bounds, gravity = 0, bounce = 1) {
  if (
    !(
      dt >= 0 &&
      dt <= 1 &&
      bounce >= 0 &&
      bounce <= 1 &&
      bounds.width >= body.width &&
      bounds.height >= body.height
    )
  )
    throw Error("Invalid simulation step or bounds")
  body.vy += gravity * dt
  for (const [axis, size, speed] of [
    ["x", "width", "vx"],
    ["y", "height", "vy"],
  ]) {
    const lo = bounds[axis],
      hi = lo + bounds[size] - body[size]
    body[axis] += body[speed] * dt
    if (body[axis] < lo || body[axis] > hi) {
      body[axis] = Math.max(lo, Math.min(hi, body[axis]))
      body[speed] *= -bounce
    }
  }
  return body
}
export function createBehavior(initial, transitions) {
  let current = initial
  return {
    get state() {
      return current
    },
    send(event) {
      const row = transitions[current]
      if (row && Object.prototype.hasOwnProperty.call(row, event)) current = row[event]
      return current
    },
  }
}
