import {
  World,
  Vec3,
  Body,
  Box,
  Sphere,
  Material,
  DistanceConstraint,
  RaycastResult,
} from "cannon-es"
import { physics } from "./physics.js"
const vec = (a) => new Vec3(...a)
function init(g, contact) {
  const w = new World({ gravity: vec(g) })
  for (const kind of ["begin", "end"])
    w.addEventListener(kind + "Contact", (e) => contact(kind, e.bodyA, e.bodyB))
  return {
    add(p, s, m, sensor, restitution, friction) {
      const shape = typeof s === "number" ? new Sphere(s) : new Box(vec(s.map((x) => x / 2)))
      const b = new Body({
        position: vec(p),
        shape,
        mass: m,
        material: new Material({ friction, restitution }),
        collisionResponse: !sensor,
      })
      w.addBody(b)
      return b
    },
    read: (b) => ({
      position: b.position.toArray(),
      velocity: b.velocity.toArray(),
      rotation: b.quaternion.toArray(),
    }),
    impulse: (b, v) => b.applyImpulse(vec(v)),
    velocity: (b, v) => b.velocity.copy(vec(v)),
    remove: (b) => w.removeBody(b),
    distance(a, b, length) {
      const j = new DistanceConstraint(a, b, length)
      w.addConstraint(j)
      return j
    },
    unlink: (j) => w.removeConstraint(j),
    step: (dt) => w.step(dt),
    ray(a, b) {
      const hit = new RaycastResult()
      w.raycastClosest(vec(a), vec(b), {}, hit)
      return hit.body
    },
  }
}
export function createPhysics3D(gravity = [0, -9.81, 0]) {
  return physics(3, init, gravity)
}
