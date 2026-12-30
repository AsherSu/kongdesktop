import { createHash } from "node:crypto"

// Canonical UTF-8 JSON keeps metadata hashes independent of property order.
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]"
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonical(value[k]))
        .join(",") +
      "}"
    )
  return JSON.stringify(value)
}
export function integrity(pack) {
  const files =
    pack.manifest.kind === "theme"
      ? {
          "manifest.json": canonical(pack.manifest),
          "theme.json": canonical(pack.theme),
          LICENSE: pack.license,
        }
      : {
          "manifest.json": canonical(pack.manifest),
          "widget.tsx": pack.source,
          ...(pack.gpu && { "gpu.json": pack.gpu }),
          ...(pack.web &&
            Object.fromEntries(
              Object.entries(pack.web).map(([path, bytes]) => [path, Buffer.from(bytes, "base64")]),
            )),
          "widget.js": pack.script,
          LICENSE: pack.license,
          "widget-config.json": canonical({
            size: pack.size,
            ...(pack.material && { material: pack.material }),
          }),
          ...(pack.settings && { "settings.json": canonical(pack.settings) }),
          ...(pack.sourceInfo && { "source-info.json": canonical(pack.sourceInfo) }),
        }
  for (const [path, base64] of Object.entries(pack.assets ?? {}))
    files[path] = Buffer.from(base64, "base64")
  for (const [path, source] of Object.entries(pack.modules ?? {})) files[path] = source
  return {
    sha256: Object.fromEntries(
      Object.entries(files).map(([path, bytes]) => [
        path,
        createHash("sha256").update(bytes).digest("hex"),
      ]),
    ),
  }
}
export function verifyIntegrity(pack) {
  if (!Object.hasOwn(pack, "integrity")) return
  const expected = integrity(pack),
    actual = pack.integrity
  if (
    !actual ||
    Object.keys(actual).length !== 1 ||
    !actual.sha256 ||
    canonical(actual) !== canonical(expected)
  )
    throw Error("Package integrity check failed")
}
