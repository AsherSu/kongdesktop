import { widget, useScene, useGameLoop, useRef, createPhysics3D, useState } from "@kong/widget"
export default widget(
  { size: [420, 300], game: { hz: 30 }, material: { type: "none", fallback: "#00000000" } },
  () => {
    const scene = useScene(),
      started = useRef(false)
    const [simulation] = useState(() => {
      const world = createPhysics3D([0, -3, 0])
      world.add({
        shape: "box",
        size: [8, 0.2, 4],
        mass: 0,
        position: [0, -0.46, 0],
        restitution: 0.8,
      })
      const ball = world.add({
        shape: "sphere",
        size: 0.36,
        position: [0, 0, 0],
        restitution: 0.85,
      })
      return { world, ball }
    })
    if (!started.current) {
      started.current = true
      scene.ids.forEach((name, i) => {
        const body = scene.entity(name)
        if (body.clips.length) body.play(body.clips[0], { speed: 1 + i * 0.35 })
        if (i) body.set({ green: 0.62, blue: 0.22 })
      })
    }
    useGameLoop(({ dt, pointer }) => {
      scene.camera.yaw += dt * 0.16
      if (scene.camera.yaw > Math.PI * 2) scene.camera.yaw -= Math.PI * 2
      const { world, ball } = simulation
      if (pointer.pressed && scene.pick(pointer.x, pointer.y, 420, 300))
        world.velocity(ball, [0, 1.75, 0])
      world.step(dt)
      const orb = scene.entity(scene.ids[scene.ids.length - 1])
      orb.set({ py: world.read(ball).position[1] + (scene.ids.length > 1 ? 0.16 : 0) })
      scene.camera.distance = Math.max(
        2.8,
        Math.min(8, scene.camera.distance + pointer.wheel * 0.25),
      )
      if (pointer.down) {
        const picked = scene.pick(pointer.x, pointer.y, 420, 300)
        if (picked) scene.entity(picked.id).set({ ry: pointer.x / 35 })
      }
    })
    return (
      <stack>
        <gpuScene
          {...scene.props}
          fallbackImage="assets/still.png"
          fps={30}
          onPress={() => {}}
          class="w-[420px] h-[300px]"
        />
      </stack>
    )
  },
)
