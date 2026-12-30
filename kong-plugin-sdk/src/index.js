import { widget as mount, flushHostFrame } from "../vendor/weaver/reconciler.ts"
import {
  input,
  output,
  kong,
  setCircleSummary,
  setGameRate,
  useGameLoop,
  usePointer,
  useKeyboard,
  setHitRegions,
  playTone,
} from "./bridge.js"
import { configureState, restoreState, readState, writeState } from "./storage.js"
import { useState } from "../vendor/weaver/reconciler.ts"
import { jsx as makeElement } from "../vendor/weaver/jsx-runtime.ts"
export { kong } from "./bridge.js"
export { useState, useRef } from "../vendor/weaver/reconciler.ts"
export { setHitRegions, playTone, useGameLoop, usePointer, useKeyboard }
export function Sprite({ frames, fps = 12, playing = true, alt = "", ...props }) {
  if (
    !Array.isArray(frames) ||
    !frames.length ||
    frames.length > 8 ||
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 60
  )
    throw Error("Sprite requires 1–8 frames and 1–60 fps")
  const [frame, setFrame] = useState(0)
  useGameLoop(() => {
    if (playing) setFrame((old) => (old + 1) % frames.length)
  }, fps)
  return makeElement("image", { ...props, src: frames[frame | 0] ?? frames[0] })
}
export function usePersistentState(key, initial) {
  const [value, setValue] = useState(() => readState(key, initial))
  return [
    value,
    (next) =>
      setValue((previous) => writeState(key, typeof next === "function" ? next(previous) : next)),
  ]
}

export function widget(config, component) {
  configureState(config.state)
  if (config.game) setGameRate(config.game.hz ?? 30)
  let started = false
  function prepare(request) {
    if (!started) restoreState(request.storage)
    const changed = input(request)
    if (!started) {
      mount({ ...config, name: "Kong" }, component)
      started = true
    } else flushHostFrame(changed)
  }
  return {
    prepare,
    finish() {
      flushHostFrame(false)
      return output()
    },
    render(request) {
      prepare(request)
      return output()
    },
  }
}
// The summary runs inside the dependency collection pass. Hidden detail
// components are unmounted so they cannot subscribe or schedule animation.
export function circle(config, component) {
  return widget(config, () => {
    const summary = config.summary()
    if (
      !summary ||
      !["idle", "active", "warning", "error", "unknown"].includes(summary.state) ||
      typeof summary.value !== "string" ||
      [...summary.value].length > 4 ||
      typeof summary.hint !== "string" ||
      [...summary.hint].length > 80 ||
      (summary.badge !== undefined &&
        (!Number.isInteger(summary.badge) || summary.badge < 0 || summary.badge > 99999)) ||
      (summary.progress !== undefined &&
        (!Number.isFinite(summary.progress) || summary.progress < 0 || summary.progress > 1)) ||
      (summary.visible !== undefined && typeof summary.visible !== "boolean") ||
      (summary.detail !== undefined &&
        (!summary.detail ||
          summary.detail.template !== "metrics" ||
          typeof summary.detail.title !== "string" ||
          [...summary.detail.title].length > 120 ||
          !Array.isArray(summary.detail.metrics) ||
          summary.detail.metrics.length > 8 ||
          summary.detail.metrics.some(
            (row) =>
              !row ||
              typeof row.label !== "string" ||
              [...row.label].length > 48 ||
              typeof row.value !== "string" ||
              [...row.value].length > 80,
          )))
    )
      throw Error("Invalid circle summary")
    setCircleSummary(summary)
    return kong.circleExpanded ? component() : makeElement("panel", {})
  })
}
export { overlaps, stepBody, createBehavior } from "./game.js"
import { createScene } from "./scene.js"
import { useRef } from "../vendor/weaver/reconciler.ts"
export { createScene }
export function useScene(source = "main") {
  const ref = useRef(null),
    [, refresh] = useState(0)
  if (!ref.current || ref.current.source !== source)
    ref.current = { source, scene: createScene(source) }
  const scene = ref.current.scene
  useGameLoop(({ dt }) => {
    scene.step(dt)
    refresh((i) => i + 1)
  })
  return scene
}
export { seededRandom } from "./physics.js"
export { createPhysics2D } from "./physics2d.js"
export { createPhysics3D } from "./physics3d.js"
