// Only JSON values cross the process boundary. The desktop host owns all files.
const limit = 8192
let config,
  data = {},
  revision = 0,
  started = false
function copy(value) {
  const seen = new Set()
  function check(v, depth) {
    if (depth > 8) throw Error("State exceeds depth 8")
    if (v === null || typeof v === "string" || typeof v === "boolean") return
    if (typeof v === "number" && Number.isFinite(v)) return
    if (typeof v !== "object" || seen.has(v)) throw Error("State must contain finite JSON values")
    seen.add(v)
    if (Array.isArray(v))
      for (let i = 0; i < v.length; i++)
        if (!Object.hasOwn(v, i)) throw Error("State arrays cannot have holes")
    if (
      !Array.isArray(v) &&
      Object.getPrototypeOf(v) !== Object.prototype &&
      Object.getPrototypeOf(v) !== null
    )
      throw Error("State must contain plain JSON objects")
    for (const key of Object.keys(v)) {
      if (["__proto__", "constructor", "prototype"].includes(key)) throw Error("Reserved state key")
      check(v[key], depth + 1)
    }
    seen.delete(v)
  }
  check(value, 0)
  const raw = JSON.stringify(value)
  if (unescape(encodeURIComponent(raw)).length > limit) throw Error("State exceeds 8 KiB")
  return JSON.parse(raw)
}
export function configureState(options) {
  config = options
  if (config && (!Number.isInteger(config.version) || config.version < 1 || config.version > 65535))
    throw Error("State version must be between 1 and 65535")
}
export function restoreState(saved) {
  if (started) return
  started = true
  if (!config || !saved) return
  if (!Number.isInteger(saved.version) || saved.version < 1 || saved.version > config.version)
    throw Error("Unsupported saved state version")
  let value = copy(saved.data)
  if (saved.version !== config.version) {
    if (typeof config.migrate !== "function") throw Error("State migration required")
    value = copy(config.migrate(value, saved.version))
  }
  if (!value || Array.isArray(value) || typeof value !== "object")
    throw Error("State must be an object")
  data = value
}
export function readState(key, initial) {
  if (!config) throw Error("usePersistentState requires widget state.version")
  if (
    typeof key !== "string" ||
    !/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(key) ||
    ["constructor", "prototype"].includes(key)
  )
    throw Error("Invalid persistent state key")
  return Object.hasOwn(data, key)
    ? copy(data[key])
    : copy(typeof initial === "function" ? initial() : initial)
}
export function writeState(key, value) {
  const next = copy({ ...data, [key]: value })
  data = next
  revision++
  return copy(value)
}
export function exportState() {
  return config ? { version: config.version, data: copy(data), revision } : undefined
}
