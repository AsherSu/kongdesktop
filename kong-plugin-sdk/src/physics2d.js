import { World, Vec2, Circle, Box, DistanceJoint } from "planck"
import { physics } from "./physics.js"
const vec = (a) => new Vec2(...a),
  array = (v) => [v.x, v.y]
function init(g, contact) {
  const w = new World(vec(g))
  for (const kind of ["begin", "end"])
    w.on(kind + "-contact", (c) =>
      contact(kind, c.getFixtureA().getBody(), c.getFixtureB().getBody()),
    )
  return {
    add(p, s, m, sensor, restitution, friction) {
      const b = w.createBody({ type: m ? "dynamic" : "static", position: vec(p) })
      const round = typeof s === "number",
        area = round ? Math.PI * s * s : s[0] * s[1]
      b.createFixture(round ? new Circle(s) : new Box(s[0] / 2, s[1] / 2), {
        density: m / area,
        isSensor: sensor,
        restitution,
        friction,
      })
      return b
    },
    read: (b) => ({
      position: array(b.getPosition()),
      velocity: array(b.getLinearVelocity()),
      rotation: b.getAngle(),
    }),
    impulse: (b, v) => b.applyLinearImpulse(vec(v), b.getWorldCenter(), true),
    velocity: (b, v) => b.setLinearVelocity(vec(v)),
    remove: (b) => w.destroyBody(b),
    distance: (a, b, length) =>
      w.createJoint(new DistanceJoint({ length }, a, b, a.getWorldCenter(), b.getWorldCenter())),
    unlink: (j) => w.destroyJoint(j),
    step: (dt) => w.step(dt),
    ray(a, b) {
      let hit = null
      w.rayCast(vec(a), vec(b), (fixture, p, n, f) => {
        hit = fixture.getBody()
        return f
      })
      return hit
    },
  }
}
export function createPhysics2D(gravity = [0, -9.81]) {
  return physics(2, init, gravity)
}
