import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const MAX_TOTAL = 16 * 1024 * 1024,
  MAX_FILE = 8 * 1024 * 1024
const validPath = (path) =>
  typeof path === "string" &&
  path.length <= 192 &&
  /^web\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.(?:html|js|mjs|css|json|glb|gltf|bin|png|jpg|jpeg|webp|svg|woff2?)$/.test(
    path,
  ) &&
  !/\/(con|prn|aux|nul|com[0-9]|lpt[0-9])[/.]/.test(path)
export function validateWebAssets(files) {
  if (
    !files ||
    typeof files !== "object" ||
    Array.isArray(files) ||
    Object.keys(files).length < 1 ||
    Object.keys(files).length > 128
  )
    throw Error("Expected 1–128 packaged web resources")
  let total = 0
  for (const [path, encoded] of Object.entries(files)) {
    if (!validPath(path)) throw Error("Invalid web resource path " + path)
    if (typeof encoded !== "string" || encoded.length > Math.ceil((MAX_FILE * 4) / 3) + 4)
      throw Error("Invalid web resource encoding " + path)
    const bytes = Buffer.from(encoded, "base64")
    if (bytes.toString("base64") !== encoded || bytes.length > MAX_FILE)
      throw Error("Web resource size or encoding invalid " + path)
    total += bytes.length
    if (total > MAX_TOTAL) throw Error("Web resource package exceeds 16 MiB")
    if (path.endsWith(".html")) {
      const html = bytes.toString("utf8")
      if (/<\s*(iframe|object|embed)\b|https?:\/\//i.test(html))
        throw Error("Web entry must not embed remote or nested content")
    }
  }
  if (!Object.keys(files).some((path) => /^web\/.+\.html$/i.test(path)))
    throw Error("Web package needs a web/*.html entry")
  return files
}
export function collectWebAssets(directory) {
  const root = join(directory, "web")
  if (!existsSync(root)) return undefined
  const result = Object.create(null)
  let total = 0
  function visit(path, name, depth) {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) throw Error("Web resource symlinks are unsupported")
    if (stat.isDirectory()) {
      if (depth > 8) throw Error("Web resource directory is too deep")
      for (const entry of readdirSync(path).sort())
        visit(join(path, entry), name + "/" + entry, depth + 1)
      return
    }
    total += stat.size
    if (
      !stat.isFile() ||
      !validPath(name) ||
      stat.size > MAX_FILE ||
      total > MAX_TOTAL ||
      Object.keys(result).length >= 128
    )
      throw Error("Unsupported web resource or budget exceeded " + name)
    result[name] = readFileSync(path).toString("base64")
  }
  visit(root, "web", 0)
  return validateWebAssets(result)
}
