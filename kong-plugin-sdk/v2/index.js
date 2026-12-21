import { widget as mount, flushHostFrame } from "../vendor/weaver/reconciler.ts"
import { input, output } from "./bridge.js"
import { configureState, restoreState, readState, writeState } from "./storage.js"
import { useState } from "../vendor/weaver/reconciler.ts"
export { kong } from "./bridge.js"
export { useState, useRef } from "../vendor/weaver/reconciler.ts"

export function usePersistentState(key, initial) {
  const [value, setValue] = useState(() => readState(key, initial))
  return [value, next => setValue(previous => writeState(key, typeof next === "function" ? next(previous) : next))]
}

export function widget(config, component) {
  configureState(config.state)
  let started = false
  function prepare(request) {
    if (!started) restoreState(request.storage)
    const changed=input(request)
    if(!started){mount({...config,name:"Kong"},component);started=true}
    else flushHostFrame(changed)
  }
  return {
    prepare,
    finish(){flushHostFrame(false);return output()},
    render(request) {
      prepare(request)
      return output()
    }
  }
}
