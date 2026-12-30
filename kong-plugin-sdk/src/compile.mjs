import {
  packageManifest,
  settingsFor,
  validateSettings,
  slotSpec,
  settingsTypes,
} from "./settings.mjs"
import { collectGpu, gpuFeatures } from "./gpu.mjs"
import { collectAssets } from "./assets.mjs"
import { collectWebAssets } from "./web-assets.mjs"
import { integrity } from "./integrity.mjs"
import { collectModules, resolveSource, validateImports } from "./sources.mjs"
import { build } from "esbuild"
import ts from "typescript"
import { readFileSync, existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import fields from "../schema/fields.json" with { type: "json" }
import actions from "../schema/actions.json" with { type: "json" }

const sdk = dirname(fileURLToPath(import.meta.url))
const vendor = join(sdk, "../vendor/weaver")
const read = (path) => readFileSync(path, "utf8")
function analyze(path, permissions, sources, infer = false) {
  const suggested = new Set()
  const root = dirname(path)
  const options = {
    noEmit: true,
    strict: true,
    target: ts.ScriptTarget.ES2020,
    types: [],
    allowImportingTsExtensions: true,
    lib: ["lib.es2020.d.ts"],
    jsx: ts.JsxEmit.ReactJSX,
    jsxImportSource: "@kong/widget",
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    paths: {
      "@kong/widget": [join(sdk, "index.d.ts")],
      "@kong/widget/jsx-runtime": [join(sdk, "jsx-runtime.d.ts")],
    },
  }
  const host = ts.createCompilerHost(options)
  const loadFile = host.readFile.bind(host)
  const schema = settingsFor(root)
  if (schema)
    host.readFile = (file) => {
      const text = loadFile(file)
      return resolve(file) === join(sdk, "index.d.ts") ? settingsTypes(text, schema) : text
    }
  const program = ts.createProgram(
    Object.keys(sources).map((name) => join(root, name)),
    options,
    host,
  )
  const errors = ts.getPreEmitDiagnostics(program)
  if (errors.length)
    throw Error(
      ts.formatDiagnostics(errors, {
        getCurrentDirectory: process.cwd,
        getCanonicalFileName: (f) => f,
        getNewLine: () => "\n",
      }),
    )
  const source = program.getSourceFile(path)
  let size,
    material,
    highRefresh = false,
    particles = false,
    gpuScene = false,
    webScene = false,
    game = false,
    roam = false,
    tone = false
  function visit(node, inFunction = false, current = source) {
    if (current === source && ts.isExportAssignment(node) && ts.isCallExpression(node.expression)) {
      const config = node.expression.arguments[0]
      if (config && ts.isObjectLiteralExpression(config)) {
        const prop = config.properties.find((p) => p.name?.getText() === "size")
        if (prop && ts.isPropertyAssignment(prop) && ts.isArrayLiteralExpression(prop.initializer))
          size = prop.initializer.elements.map((n) =>
            ts.isNumericLiteral(n) ? Number(n.text) : NaN,
          )
        const gameplay = config.properties.find((p) => p.name?.getText() === "game")
        if (gameplay) {
          if (
            !ts.isPropertyAssignment(gameplay) ||
            !ts.isObjectLiteralExpression(gameplay.initializer)
          )
            throw Error("game must be a literal object")
          game = true
          const space = gameplay.initializer.properties.find((p) => p.name?.getText() === "space")
          if (space) {
            if (!ts.isPropertyAssignment(space) || !ts.isStringLiteral(space.initializer))
              throw Error("Expected a literal game space")
            roam = space.initializer.text === "roam"
          }
        }
        const appearance = config.properties.find((p) => p.name?.getText() === "material")
        if (appearance) {
          if (
            !ts.isPropertyAssignment(appearance) ||
            !ts.isObjectLiteralExpression(appearance.initializer)
          )
            throw Error("material must be a literal object")
          material = {}
          for (const p of appearance.initializer.properties) {
            if (!ts.isPropertyAssignment(p) || !ts.isStringLiteral(p.initializer))
              throw Error("material properties must be literal strings")
            material[p.name.getText()] = p.initializer.text
          }
          if (
            Object.keys(material).length !== 2 ||
            !["glass", "none"].includes(material.type) ||
            !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(material.fallback)
          )
            throw Error("Invalid material or fallback")
          if (material.fallback.length === 7) material.fallback += "ff"
        }
      }
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText() === "particles"
    )
      particles = true
    if (
      ts.isIdentifier(node) &&
      node.parent &&
      ((ts.isCallExpression(node.parent) && node.parent.expression === node) ||
        ts.isImportSpecifier(node.parent))
    ) {
      if (
        [
          "useGameLoop",
          "usePointer",
          "useKeyboard",
          "useScene",
          "setHitRegions",
          "Sprite",
        ].includes(node.text)
      )
        game = true
      if (node.text === "playTone") tone = true
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText() === "gpuScene"
    )
      gpuScene = true
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText() === "webScene"
    )
      webScene = true
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText() === "fps" &&
      node.initializer &&
      ts.isJsxExpression(node.initializer) &&
      node.initializer.expression &&
      ts.isNumericLiteral(node.initializer.expression) &&
      Number(node.initializer.expression.text) > 60
    )
      highRefresh = true
    if (
      ts.isJsxAttribute(node) &&
      node.name.getText() === "bind" &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      const field = fields.find((f) => f.group === node.initializer.text)
      if (field) {
        suggested.add(field.permission)
        if (!infer && !permissions.includes(field.permission))
          throw Error(
            current.fileName +
              ":" +
              (current.getLineAndCharacterOfPosition(node.getStart()).line + 1) +
              " Missing manifest permission " +
              field.permission,
          )
      }
    }
    if (ts.isPropertyAccessExpression(node) && node.expression.getText() === "kong") {
      const field = fields.find((f) => f.group === node.name.text)
      const action = ts.isPropertyAccessExpression(node.parent)
        ? actions.find((a) => a.group === node.name.text && a.name === node.parent.name.text)
        : undefined
      const permission = action?.permission ?? field?.permission
      const line = current.getLineAndCharacterOfPosition(node.getStart()).line + 1
      if (!inFunction)
        throw Error(
          current.fileName + ":" + line + " Read kong properties inside the widget function",
        )
      if (permission) suggested.add(permission)
      if (!infer && permission && !permissions.includes(permission))
        throw Error(current.fileName + ":" + line + " Missing manifest permission " + permission)
    }
    ts.forEachChild(node, (child) => visit(child, inFunction || ts.isFunctionLike(node), current))
  }
  for (const name of Object.keys(sources)) {
    const current = program.getSourceFile(join(root, name))
    visit(current, false, current)
  }
  if (size?.length !== 2 || !size.every((n) => Number.isInteger(n) && n >= 80 && n <= 1024))
    throw Error(
      "Expected export default widget({size: [width, height]}, ...) with literal dimensions 80–1024",
    )
  return {
    size,
    material,
    highRefresh,
    particles,
    gpuScene,
    webScene,
    game,
    roam,
    tone,
    permissions: [...suggested].sort(),
  }
}
export async function suggestPermissions(directory) {
  const path = resolve(directory, "widget.tsx"),
    source = read(path)
  const modules = collectModules(directory, Buffer.byteLength(source))
  const sources = { "widget.tsx": source, ...modules }
  await validateImports(sources)
  return analyze(path, [], sources, true).permissions
}

export async function compile(directory, sourceManifest) {
  const manifest = packageManifest(sourceManifest)
  const path = resolve(directory, "widget.tsx"),
    source = read(path)
  if (Buffer.byteLength(source) > 32768) throw Error("widget.tsx exceeds 32 KiB")
  const modules = collectModules(directory, Buffer.byteLength(source))
  const sources = { "widget.tsx": source, ...modules }
  await validateImports(sources)
  // Compile only the captured entry and bounded src files. Never run package
  // scripts or use the project's tsconfig, plugins, loader or build hooks.
  const settings = settingsFor(directory)
  const slot = slotSpec(manifest.slot)
  if (manifest.kind === "extension" && !slot) throw Error("Invalid widget slot")
  const gpuResource = collectGpu(directory)
  const result = await build({
    define: {
      __KONG_SCENES__: JSON.stringify(gpuResource ? (JSON.parse(gpuResource).models ?? {}) : {}),
      __KONG_SETTINGS__: JSON.stringify(settings ? validateSettings(settings) : {}),
    },
    entryPoints: ["widget.tsx"],
    bundle: true,
    write: false,
    minify: true,
    target: "es2020",
    format: "iife",
    globalName: "entry",
    jsx: "automatic",
    jsxImportSource: "@kong/widget",
    tsconfigRaw: {},
    logLevel: "silent",
    plugins: [
      {
        name: "kong-imports",
        setup(builder) {
          // Third party engine initialization is needed only for a referenced factory.
          builder.onResolve({ filter: /^\.\/physics[23]d\.js$/ }, (args) => {
            if (args.importer === join(sdk, "index.js"))
              return { path: resolve(sdk, args.path), sideEffects: false }
          })
          builder.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === "entry-point")
              return { path: "widget.tsx", namespace: "kong-project" }
            if (args.namespace !== "kong-project") return
            if (args.path === "@kong/widget") return { path: join(sdk, "index.js") }
            if (args.path === "@kong/widget/jsx-runtime")
              return { path: join(vendor, "jsx-runtime.ts") }
            return {
              path: resolveSource(args.importer, args.path, sources),
              namespace: "kong-project",
            }
          })
          builder.onLoad({ filter: /.*/, namespace: "kong-project" }, (args) => ({
            contents: sources[args.path],
            loader: args.path.endsWith(".tsx") ? "tsx" : "ts",
          }))
        },
      },
    ],
  })
  const requires = Object.hasOwn(manifest, "requires") ? manifest.requires : []
  if (!Array.isArray(requires) || new Set(requires).size !== requires.length)
    throw Error("Expected unique required capabilities")
  const assets = collectAssets(directory)
  const web = collectWebAssets(directory)
  const gpu = gpuResource
  const { size, material, highRefresh, particles, gpuScene, webScene, game, roam, tone } = analyze(
    path,
    manifest.permissions,
    sources,
  )
  if (gpuScene && !gpu) throw Error("gpuScene requires gpu.json in the project root")
  if (webScene && !web) throw Error("webScene requires packaged web/ resources")
  if (web && (!webScene || manifest.kind !== "widget"))
    throw Error("web/ requires a standalone webScene widget")
  if (webScene && gpu) throw Error("gpuScene and webScene cannot share one package yet")
  const infoPath = join(directory, "source-info.json"),
    licensePath = join(directory, "LICENSE")
  const sourceInfo = existsSync(infoPath) ? JSON.parse(read(infoPath)) : undefined
  const authorLicense = existsSync(licensePath) ? read(licensePath) : ""
  if (Buffer.byteLength(authorLicense) > 65536) throw Error("License exceeds 64 KiB")
  const engineNotices = [
    ["createPhysics2D", "planck/LICENSE.txt"],
    ["createPhysics3D", "cannon-es/LICENSE"],
  ]
    .filter(([symbol]) => Object.values(sources).some((text) => text.includes(symbol)))
    .map(([, file]) => read(join(sdk, "../node_modules", file)))
  const notice = [
    ...engineNotices,
    read(join(vendor, "README.md")),
    read(join(vendor, "LICENSE")),
  ].join("\n")
  const license = authorLicense.endsWith(notice)
    ? authorLicense
    : (authorLicense ? authorLicense + "\n\n" : "") + notice
  if (Buffer.byteLength(license) > 65536) throw Error("Complete license exceeds 64 KiB")
  const pack = {
    manifest: {
      ...manifest,
      requires: [
        ...new Set([
          ...requires,
          ...(gpu ? gpuFeatures : []),
          ...(gpu && JSON.parse(gpu).version === 2 ? ["gpu.modelScene"] : []),
          ...(particles ? ["paint.particles"] : []),
          ...(webScene ? ["paint.webScene", "package.webAssets"] : []),
          ...(highRefresh ? ["canvas.highRefresh"] : []),
          ...(game || roam ? ["game.loop", "input.game", "input.gameEdges"] : []),
          ...(roam ? ["desktop.roam"] : []),
          ...(tone ? ["audio.tone"] : []),
          "theme.variables",
          "data.binding",
          ...(slot ? [slot.feature] : []),
          ...(settings ? ["settings.schema"] : []),
          "scene.patch",
          "text.singleLine",
          "text.measure",
          "layout.clip",
          "input.navigation",
          "layout.position",
          "paint.linearGradient",
          "layout.grid",
          "paint.image",
          "paint.canvas",
          "paint.material",
          "canvas.frames",
          "data.sampleTime",
          "package.integrity",
          "state.persistence",
          "state.migration",
          ...manifest.permissions.flatMap(
            (p) =>
              ({
                "system.memory.read": ["data.memoryBytes"],
                "system.network.read": ["data.network"],
                "media.read": ["data.media"],
                "media.control": ["action.mediaToggle"],
                "weather.read": ["data.weather"],
                "calendar.read": ["data.calendar"],
                "docker.read": ["data.docker"],
                "system.storage.read": ["data.storage"],
              })[p] ?? [],
          ),
          "paint.transform",
          "paint.clipPath",
          "animation.keyframes",
          "input.pointer",
          ...(modules ? ["package.modules"] : []),
        ]),
      ],
    },
    ...(settings && { settings }),
    ...(modules && { modules }),
    ...(assets && { assets }),
    ...(web && { web }),
    ...(gpu && { gpu }),
    ...(material && { material }),
    ...(sourceInfo && { sourceInfo }),
    size,
    source,
    script: result.outputFiles[0].text + "\nconst widget=entry.default",
    license,
  }
  return { ...pack, integrity: integrity(pack) }
}
