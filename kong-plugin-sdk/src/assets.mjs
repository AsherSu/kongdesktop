import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { PNG } from "pngjs"

const reserved = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/
export function validAssetPath(path) {
  if (
    typeof path !== "string" ||
    path.length > 128 ||
    !path.startsWith("assets/") ||
    !path.endsWith(".png")
  )
    return false
  const parts = path.slice(0, -4).split("/")
  return parts.length >= 2 && parts.every((p) => /^[a-z0-9_-]+$/.test(p) && !reserved.test(p))
}
export function validateAssets(assets) {
  if (
    !assets ||
    typeof assets !== "object" ||
    Array.isArray(assets) ||
    Object.keys(assets).length > 8
  )
    throw Error("Expected at most 8 PNG assets")
  let total = 0,
    pixels = 0
  for (const [path, encoded] of Object.entries(assets)) {
    if (!validAssetPath(path)) throw Error("Invalid asset path " + path)
    if (
      typeof encoded !== "string" ||
      encoded.length > 349528 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)
    )
      throw Error("Invalid asset base64 " + path)
    const bytes = Buffer.from(encoded, "base64")
    if (
      bytes.toString("base64") !== encoded ||
      bytes.length < 45 ||
      bytes.length > 256 * 1024 ||
      !bytes.subarray(0, 16).equals(Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"))
    )
      throw Error("Invalid PNG header or size " + path)
    const width = bytes.readUInt32BE(16),
      height = bytes.readUInt32BE(20)
    total += bytes.length
    pixels += width * height
    if (
      !width ||
      !height ||
      width > 1024 ||
      height > 1024 ||
      total > 512 * 1024 ||
      pixels > 4 * 1024 * 1024
    )
      throw Error("PNG asset budget exceeded " + path)
    let offset = 8,
      end = false
    while (offset + 12 <= bytes.length) {
      const size = bytes.readUInt32BE(offset),
        next = offset + size + 12,
        kind = bytes.toString("ascii", offset + 4, offset + 8)
      if (next > bytes.length) throw Error("Truncated PNG " + path)
      if (["acTL", "fcTL", "fdAT"].includes(kind)) throw Error("Animated PNG is unsupported")
      if (kind === "IEND") {
        end = size === 0 && next === bytes.length
        break
      }
      offset = next
    }
    if (!end) throw Error("Invalid PNG end " + path)
    PNG.sync.read(bytes, { checkCRC: true })
  }
  return assets
}
export function collectAssets(directory) {
  const assets = Object.create(null),
    root = join(directory, "assets")
  if (!existsSync(root)) return undefined
  function visit(path, name, depth) {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) throw Error("Asset symlinks are unsupported")
    if (stat.isDirectory()) {
      if (depth > 8) throw Error("Asset directory is too deep")
      for (const entry of readdirSync(path).sort())
        visit(join(path, entry), name + "/" + entry, depth + 1)
    } else {
      if (
        !stat.isFile() ||
        !validAssetPath(name) ||
        stat.size > 256 * 1024 ||
        Object.keys(assets).length >= 8
      )
        throw Error("Unsupported asset or asset budget exceeded " + name)
      assets[name] = readFileSync(path).toString("base64")
    }
  }
  visit(root, "assets", 0)
  return validateAssets(assets)
}
