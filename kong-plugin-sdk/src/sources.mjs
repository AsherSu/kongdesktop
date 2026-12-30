import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs"
import { join, posix } from "node:path"

const reserved = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/
export function validModulePath(path) {
  return (
    typeof path === "string" &&
    path.length <= 128 &&
    /^src\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.tsx?$/.test(path) &&
    path
      .replace(/\.tsx?$/, "")
      .split("/")
      .every((part) => !reserved.test(part))
  )
}
export function validateModules(modules, entryBytes = 0) {
  if (
    !modules ||
    typeof modules !== "object" ||
    Array.isArray(modules) ||
    Object.keys(modules).length > 16
  )
    throw Error("Expected at most 16 source modules")
  let total = entryBytes
  for (const [path, source] of Object.entries(modules)) {
    if (!validModulePath(path) || typeof source !== "string" || Buffer.byteLength(source) > 16384)
      throw Error("Invalid source module path or 16 KiB budget")
    total += Buffer.byteLength(source)
  }
  if (total > 65536) throw Error("Combined source exceeds 64 KiB")
}
export function collectModules(directory, entryBytes) {
  const modules = Object.create(null),
    root = join(directory, "src")
  if (!existsSync(root)) return undefined
  function visit(path, name, depth) {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) throw Error("Source module symlinks are unsupported")
    if (stat.isDirectory()) {
      if (depth > 8) throw Error("Source directory is too deep")
      for (const item of readdirSync(path).sort())
        visit(join(path, item), name + "/" + item, depth + 1)
    } else {
      if (
        !stat.isFile() ||
        !validModulePath(name) ||
        stat.size > 16384 ||
        Object.keys(modules).length >= 16
      )
        throw Error("Invalid source module or source budget")
      modules[name] = readFileSync(path, "utf8")
    }
  }
  visit(root, "src", 0)
  validateModules(modules, entryBytes)
  return modules
}
export function resolveSource(importer, specifier, sources) {
  if (!specifier.startsWith(".") || specifier.includes("\\") || specifier.includes(":"))
    throw Error("Only @kong/widget and relative src modules are available")
  const path = posix.normalize(posix.join(posix.dirname(importer), specifier))
  const candidates = [path, path + ".ts", path + ".tsx"]
  const found = candidates.filter((p) => validModulePath(p) && Object.hasOwn(sources, p))
  if (found.length !== 1) throw Error("Missing or ambiguous source module " + specifier)
  return found[0]
}
export async function validateImports(sources) {
  const { default: ts } = await import("typescript")
  for (const [path, text] of Object.entries(sources)) {
    const source = ts.createSourceFile(
      path,
      text,
      ts.ScriptTarget.ES2020,
      true,
      path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    if (
      source.referencedFiles.length ||
      source.typeReferenceDirectives.length ||
      source.libReferenceDirectives.length
    )
      throw Error("Source reference directives are unsupported")
    function check(specifier) {
      if (!ts.isStringLiteral(specifier)) throw Error("Expected a literal source module")
      if (["@kong/widget", "@kong/widget/jsx-runtime"].includes(specifier.text)) return
      resolveSource(path, specifier.text, sources)
    }
    function visit(node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier)
        check(node.moduleSpecifier)
      if (ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node))
        throw Error("Use static source imports")
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
        throw Error("Dynamic source imports are unsupported")
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
}
