// Build-time helper. Numeric arguments are literal floats. Expressions are opaque handles.
export function graph() {
  const nodes = [],
    handles = new Map(),
    intern = new Map()
  function emit(...tuple) {
    const key = JSON.stringify(tuple)
    if (intern.has(key)) return intern.get(key)
    const handle = Object.freeze({})
    handles.set(handle, nodes.length)
    nodes.push(tuple)
    intern.set(key, handle)
    return handle
  }
  function ref(v) {
    if (Number.isFinite(v)) v = emit("const", v)
    if (!handles.has(v)) throw Error("Expected a finite literal or an expression from this graph")
    return handles.get(v)
  }
  const g = {
    nodes,
    ref,
    attr: (i) => emit("attr", i),
    uniform: (k) => emit("uniform", k),
    sampleAttr: (i, f) => emit("sampleAttr", i, ref(f)),
    texture: (name, uv) => emit("texture", name, ref(uv)),
    sw: (v, m) => emit("swizzle", ref(v), m),
  }
  for (const op of "time viewport pointer uv color vec add sub mul div dot cross min max pow step sin cos abs frac floor sqrt exp saturate normalize length mix clamp smoothstep".split(
    " ",
  ))
    g[op] = (...args) => emit(op, ...args.map(ref))
  return g
}
export function buffer(values, type = "f32") {
  const Constructor = { f32: Float32Array, u16: Uint16Array, u32: Uint32Array }[type]
  if (
    !Constructor ||
    values.some(
      (x) =>
        !Number.isFinite(x) ||
        (type !== "f32" &&
          (!Number.isInteger(x) || x < 0 || x >= 2 ** (8 * Constructor.BYTES_PER_ELEMENT))),
    )
  )
    throw Error("Invalid vertex or index")
  return Buffer.from(new Constructor(values).buffer).toString("base64")
}
