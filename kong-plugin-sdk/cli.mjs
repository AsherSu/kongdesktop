import {
  packageManifest,
  slotSpec,
  validateSettings,
  settingsFor,
  settingsTypes,
} from "./src/settings.mjs"
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  existsSync,
  readdirSync,
  unlinkSync,
  lstatSync,
  mkdtempSync,
  rmSync,
} from "node:fs"
import { join, resolve, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { tmpdir, cpus, release } from "node:os"
import { randomUUID } from "node:crypto"
import { Script } from "node:vm"
import { spawnSync } from "node:child_process"
import fields from "./schema/fields.json" with { type: "json" }
import contract from "./schema/contract.json" with { type: "json" }
import actions from "./schema/actions.json" with { type: "json" }

import { launchPackage, validateGpu } from "./src/gpu.mjs"
import { validateAssets } from "./src/assets.mjs"
import { validateWebAssets } from "./src/web-assets.mjs"
import { integrity, verifyIntegrity } from "./src/integrity.mjs"
import { validateModules } from "./src/sources.mjs"
import { diagnostic } from "./src/diagnostics.mjs"

const jsonOutput = process.argv.includes("--json")
process.argv = process.argv.filter((arg, i) => i < 2 || arg !== "--json")
const here = dirname(fileURLToPath(import.meta.url))
const bin =
  process.env.KONG_WIDGET_BIN ||
  (existsSync(join(here, "KongPluginHost.exe"))
    ? here
    : join(here, "../build-artifacts/native-rebuild/component-plugins"))
const [command, source, destination] = process.argv.slice(2)
const read = (file) => readFileSync(file, "utf8")
const check = (ok, message) => {
  if (!ok) throw Error(message)
}
const validId = (id) =>
  typeof id === "string" &&
  /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(id) &&
  id.length <= 64 &&
  !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./.test(id)
function validate(pack, bundled = false) {
  const { manifest: m, script } = pack
  check(
    m.apiVersion === contract.apiVersion,
    "Unsupported plugin apiVersion. Expected " + contract.apiVersion,
  )
  if (m.kind === "theme") {
    const theme = pack.theme
    const dock = m.slot === "dock.theme@1"
    check(
      slotSpec(m.slot)?.kind === "theme" &&
        m.entry === "theme.json" &&
        !m.id.startsWith("kong.") &&
        !m.permissions?.length &&
        Array.isArray(m.permissions) &&
        validId(m.id) &&
        typeof m.name === "string" &&
        m.name.length &&
        m.name.length <= 48 &&
        !/[\x00-\x1f]/.test(m.name) &&
        typeof m.version === "string" &&
        /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(m.version) &&
        Object.keys(m).length === 8 &&
        Object.keys(pack).length === 4 &&
        typeof pack.license === "string" &&
        !!pack.integrity &&
        Buffer.byteLength(JSON.stringify(pack)) <= 65536,
      "Invalid theme manifest",
    )
    check(
      theme &&
        Object.keys(theme).length === (dock ? 4 : 7) &&
        [theme.background, theme.accent].every(
          (c) => typeof c === "string" && /^#[a-f0-9]{6}$/i.test(c),
        ) &&
        Number.isInteger(theme.opacity) &&
        theme.opacity >= 0 &&
        theme.opacity <= 100 &&
        (dock
          ? Number.isInteger(theme.radius) && theme.radius >= 0 && theme.radius <= 50
          : ["slow", "normal", "fast"].includes(theme.speed) &&
            ["capsule", "rounded", "square", "attached"].includes(theme.shape) &&
            ["subtle", "normal", "bouncy"].includes(theme.bounce) &&
            ["spring", "smooth", "snappy"].includes(theme.motion)),
      "Invalid theme tokens",
    )
    verifyIntegrity(pack)
    return pack
  }
  if (Object.hasOwn(pack, "gpu")) validateGpu(pack)
  if (Object.hasOwn(pack, "modules")) validateModules(pack.modules, Buffer.byteLength(pack.source))
  if (Object.hasOwn(pack, "assets")) validateAssets(pack.assets)
  if (Object.hasOwn(pack, "web")) {
    check(
      m.kind === "widget" && !pack.gpu && pack.integrity,
      "Web resources require a standalone widget with integrity",
    )
    validateWebAssets(pack.web)
    check(
      Buffer.byteLength(JSON.stringify(launchPackage(pack))) <= 1048576,
      "Widget script package exceeds 1 MiB",
    )
    check(
      m.requires?.includes("paint.webScene") && m.requires?.includes("package.webAssets"),
      "Missing WebGL scene capabilities",
    )
  }
  if (pack.material)
    check(
      Object.keys(pack.material).length === 2 &&
        ["glass", "none"].includes(pack.material.type) &&
        /^#[0-9a-f]{8}$/i.test(pack.material.fallback),
      "Invalid material",
    )
  if (pack.sourceInfo) {
    check(
      Object.keys(pack.sourceInfo).length === 1 &&
        Array.isArray(pack.sourceInfo.origins) &&
        pack.sourceInfo.origins.length <= 8,
      "Invalid source information",
    )
    for (const origin of pack.sourceInfo.origins)
      check(
        Object.keys(origin).length === 3 &&
          validId(origin.id) &&
          typeof origin.name === "string" &&
          origin.name.length <= 48 &&
          /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(origin.version),
        "Invalid source origin",
      )
  }
  if (Object.hasOwn(m, "requires")) {
    check(
      Array.isArray(m.requires) && new Set(m.requires).size === m.requires.length,
      "Expected unique required capabilities",
    )
    for (const feature of m.requires)
      check(contract.features.includes(feature), "Unsupported widget capability: " + feature)
  }
  const extension = m.kind === "extension" && slotSpec(m.slot)
  if (Object.hasOwn(pack, "settings")) {
    validateSettings(pack.settings)
    check(
      m.requires?.includes("settings.schema") && !!pack.integrity,
      "Missing settings capability or integrity",
    )
  }
  if (extension)
    check(
      !extension.kind && m.permissions.every((p) => extension.permissions.includes(p)),
      "Unsupported slot permission",
    )
  check((m.kind === "widget" || extension) && m.entry === "widget.tsx", "Invalid widget")
  check(
    bundled ? m.id === "kong.widget-fixture" && m.kind === "widget" : !m.id.startsWith("kong."),
    "Invalid or reserved plugin id",
  )
  check(
    Array.isArray(pack.size) &&
      pack.size.length === 2 &&
      pack.size.every((n) => Number.isInteger(n) && n >= 80 && n <= 1024),
    "Invalid widget size",
  )
  check(
    typeof pack.source === "string" &&
      Buffer.byteLength(pack.source) <= 32768 &&
      typeof pack.license === "string",
    "Missing source or license",
  )
  verifyIntegrity(pack)
  check(
    !m.requires?.includes("package.integrity") || Object.hasOwn(pack, "integrity"),
    "Missing package integrity",
  )
  check(
    validId(m.id) &&
      typeof m.name === "string" &&
      m.name.length > 0 &&
      m.name.length <= 48 &&
      !/[\x00-\x1f]/.test(m.name),
    "Invalid widget id or name",
  )
  check(
    typeof m.version === "string" && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(m.version),
    "Expected x.y.z",
  )
  check(
    Object.keys(m).length ===
      (Object.hasOwn(m, "requires") ? 8 : 7) + (m.kind === "extension" ? 1 : 0) &&
      Object.keys(pack).length ===
        5 +
          [
            "gpu",
            "assets",
            "web",
            "material",
            "sourceInfo",
            "integrity",
            "modules",
            "settings",
          ].filter((k) => Object.hasOwn(pack, k)).length,
    "Unexpected field",
  )
  check(
    Array.isArray(m.permissions) &&
      new Set(m.permissions).size === m.permissions.length &&
      m.permissions.every((p) => [...fields, ...actions].some((f) => f.permission === p)),
    "Invalid permissions",
  )
  const limit = pack.gpu
    ? JSON.parse(pack.gpu).version === 2
      ? 25165824
      : 8388608
    : pack.web
      ? 25165824
      : 1048576
  check(
    typeof script === "string" && script.length && Buffer.byteLength(JSON.stringify(pack)) <= limit,
    "Invalid script or package exceeds " + limit / 1024 + " KiB",
  )
  new Script('"use strict";\n' + script)
  return pack
}
async function bundle(dir) {
  const manifest = packageManifest(JSON.parse(read(join(dir, "manifest.json"))))
  if (command === "header")
    check(
      ["extension", "widget"].includes(manifest.kind),
      "Expected a bundled widget or extension package",
    )
  if (manifest.kind === "theme") {
    const license = join(dir, "LICENSE")
    const pack = {
      manifest,
      theme: JSON.parse(read(join(dir, "theme.json"))),
      license: existsSync(license) ? read(license) : "",
    }
    return validate({ ...pack, integrity: integrity(pack) })
  }
  const { compile } = await import("./src/compile.mjs")
  return validate(await compile(dir, manifest), command === "header")
}
function noLinks(path) {
  let current = resolve(path)
  for (;;) {
    if (existsSync(current))
      check(!lstatSync(current).isSymbolicLink(), "Symlink paths are unsupported")
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
}
function preflight(pack) {
  if (pack.manifest.kind === "theme") return
  const temporary = mkdtempSync(join(tmpdir(), "kong-verify-"))
  try {
    const file = join(temporary, "verify.kong")
    writeFileSync(file, JSON.stringify(pack))
    const result = spawnSync(resolve(bin, "KongPluginPreview.exe"), [file, "--verify"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 10000,
    })
    check(
      result.status === 0,
      "Native package preflight failed. Rebuild KongPluginPreview and KongPluginHost. " +
        (result.stderr || result.error || ""),
    )
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}
function save(file, bytes) {
  noLinks(file)
  mkdirSync(dirname(file), { recursive: true })
  const tmp = file + "." + randomUUID() + ".tmp"
  writeFileSync(tmp, bytes, { flag: "wx" })
  renameSync(tmp, file)
}
function projectTypes(dir) {
  for (const file of ["fields.d.ts", "index.d.ts", "jsx-runtime.d.ts"])
    save(
      join(dir, ".kong", file),
      settingsTypes(
        read(join(here, "src", file)),
        file === "index.d.ts" ? settingsFor(dir) : undefined,
      ),
    )
  save(
    join(dir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2020",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          noEmit: true,
          lib: ["ES2020"],
          types: [],
          jsx: "react-jsx",
          jsxImportSource: "@kong/widget",
          paths: {
            "@kong/widget": ["./.kong/index.d.ts"],
            "@kong/widget/jsx-runtime": ["./.kong/jsx-runtime.d.ts"],
          },
        },
        include: ["widget.tsx"],
      },
      null,
      2,
    ),
  )
}
function layoutOptions(pack, args) {
  const option = (key, defaultValue, pattern) => {
    const i = args.indexOf(key)
    if (i === -1) return defaultValue
    check(pattern.test(args[i + 1] ?? ""), "Invalid " + key)
    return args.splice(i, 2)[1]
  }
  const [width, height] = option("--size", pack.size.join("x"), /^\d{2,4}x\d{2,4}$/)
    .split("x")
    .map(Number)
  const dpi = Number(option("--dpi", "96", /^\d{2,3}$/))
  check(
    width >= 80 && width <= 2048 && height >= 80 && height <= 2048,
    "--size WIDTHxHEIGHT (80–2048 DIP)",
  )
  check(dpi >= 96 && dpi <= 384, "--dpi 96–384")
  check(
    Math.round((width * dpi) / 96) * Math.round((height * dpi) / 96) <= 16777216,
    "Capture exceeds the canvas pixel budget",
  )
  return { width, height, dpi }
}

async function main() {
  if (command === "skills") {
    const { searchSkills, readSkill } = await import("./src/skills.mjs")
    const result =
      source === "--read" ? readSkill(destination) : searchSkills(process.argv.slice(3).join(" "))
    console.log(JSON.stringify(result, null, 2))
    return
  }
  const backendIndex = process.argv.indexOf("--backend")
  if (backendIndex !== -1) {
    const backend = process.argv.splice(backendIndex, 2)[1]
    check(
      ["capture", "preview", "profile", "test", "simulate"].includes(command) &&
        ["direct2d", "vello"].includes(backend),
      "--backend direct2d|vello",
    )
    process.env.KONG_WIDGET_BACKEND = backend
  }
  if (command === "theme") {
    check(source && destination, "theme <theme.json|reset> <profile>")
    const theme = source === "reset" ? {} : JSON.parse(read(source))
    const { validateTheme } = await import("./src/theme.js")
    validateTheme(theme)
    const path = join(resolve(destination), "Plugins", "theme.json")
    noLinks(dirname(path))
    noLinks(path)
    save(path, JSON.stringify(theme))
    console.log(JSON.stringify({ path, theme }))
    return
  }
  if (command === "list") {
    check(source, "list <profile>")
    const base = join(resolve(source), "Plugins")
    noLinks(base)
    const packages = []
    if (existsSync(base))
      for (const name of readdirSync(base)
        .filter((n) => n.endsWith(".kong"))
        .sort()) {
        const file = join(base, name)
        noLinks(file)
        const p = validate(JSON.parse(read(file)))
        packages.push({
          id: p.manifest.id,
          name: p.manifest.name,
          version: p.manifest.version,
          permissions: p.manifest.permissions,
          previous: existsSync(file + ".previous"),
        })
      }
    console.log(JSON.stringify(packages))
    return
  }
  if (command === "types") {
    projectTypes(source)
    return
  }
  if (command === "permissions") {
    const { suggestPermissions } = await import("./src/compile.mjs")
    const permissions = await suggestPermissions(source)
    const path = join(source, "manifest.json"),
      manifest = JSON.parse(read(path))
    if (process.argv.includes("--write"))
      save(
        path,
        JSON.stringify(
          { ...manifest, permissions: [...new Set([...manifest.permissions, ...permissions])] },
          null,
          2,
        ),
      )
    console.log(
      JSON.stringify({
        permissions,
        missing: permissions.filter((p) => !manifest.permissions.includes(p)),
        written: process.argv.includes("--write"),
      }),
    )
    return
  }
  if (command === "providers" || command === "capabilities") {
    console.log(
      JSON.stringify(
        command === "providers"
          ? fields.map((f) => ({ ...f, path: "kong." + f.group + "." + f.name }))
          : contract,
      ),
    )
    return
  }
  if (command === "edit" || command === "remix") {
    const pack = validate(JSON.parse(read(source)))
    check(destination && !existsSync(destination), "edit <plugin.kong> <new-directory>")
    let manifest = { ...pack.manifest },
      sourceInfo = pack.sourceInfo
    delete manifest.apiVersion
    if (command === "remix") {
      const index = process.argv.indexOf("--id"),
        id = process.argv[index + 1]
      check(
        index >= 0 && validId(id) && !id.startsWith("kong.") && id !== manifest.id,
        "remix <package.kong> <new-directory> --id <new.id>",
      )
      sourceInfo = {
        origins: [
          ...(sourceInfo?.origins ?? []),
          { id: manifest.id, name: manifest.name, version: manifest.version },
        ],
      }
      check(sourceInfo.origins.length <= 8, "Source origin chain exceeds 8 entries")
      manifest = { ...manifest, id, version: "1.0.0" }
    }
    save(join(destination, "manifest.json"), JSON.stringify(manifest, null, 2))
    save(join(destination, "LICENSE"), pack.license)
    if (sourceInfo) save(join(destination, "source-info.json"), JSON.stringify(sourceInfo, null, 2))
    if (pack.settings)
      save(join(destination, "settings.json"), JSON.stringify(pack.settings, null, 2))
    if (manifest.kind === "theme") {
      save(join(destination, "theme.json"), JSON.stringify(pack.theme, null, 2))
      return
    }
    save(join(destination, "widget.tsx"), pack.source)
    if (pack.gpu) save(join(destination, "gpu.json"), pack.gpu)
    for (const [path, encoded] of Object.entries(pack.web ?? {}))
      save(join(destination, path), Buffer.from(encoded, "base64"))
    for (const [path, source] of Object.entries(pack.modules ?? {}))
      save(join(destination, path), source)
    for (const [path, encoded] of Object.entries(pack.assets ?? {}))
      save(join(destination, path), Buffer.from(encoded, "base64"))
    projectTypes(destination)
    return
  }
  if (command === "import-model") {
    check(
      source && destination && existsSync(join(source, "widget.tsx")),
      "import-model <project> <model.glb|gltf|obj|fbx|scene.json>",
    )
    if (!existsSync(join(source, "model-info.json")) || destination.endsWith(".json")) {
      const { writeScene } = await import("./tools/model-import.mjs")
      const recipe = destination.endsWith(".json")
        ? JSON.parse(read(destination))
        : { models: [{ id: "model", file: destination }] }
      if (destination.endsWith(".json"))
        for (const item of recipe.models) item.file = resolve(dirname(destination), item.file)
      const report = await writeScene(source, recipe)
      // Only refresh the generated scene template's designated fallback. Custom projects own their art.
      if (
        existsSync(join(source, "scene.json")) &&
        existsSync(join(bin, "KongPluginPreview.exe")) &&
        read(join(source, "widget.tsx")).includes('fallbackImage="assets/still.png"')
      ) {
        const { preview } = await import("./src/preview.mjs")
        const pack = await bundle(source)
        preflight(pack)
        const [width, height] = pack.size
        preview(
          pack,
          bin,
          join(source, "assets/still.png"),
          (path, png) => {
            if (png.length > 262144) throw Error("Fallback PNG exceeds 256 KiB")
            save(path, png)
          },
          [],
          undefined,
          { width, height, dpi: 96 },
          undefined,
          undefined,
          { transparent: true, log: false },
        )
        report.fallback = "assets/still.png"
      }
      console.log(JSON.stringify(report))
      return
    }
    const result = spawnSync(
      process.execPath,
      [join(here, "tools/build-patrol-robot.mjs"), source, "--import", destination],
      { encoding: "utf8", windowsHide: true },
    )
    check(result.status === 0, result.stderr || "Model conversion failed")
    console.log(read(join(source, "model-info.json")))
    return
  }
  if (command === "init") {
    check(
      validId(destination) && !destination.startsWith("kong.") && destination.length <= 38,
      "init <empty dir> <your.domain>",
    )
    const options = process.argv.slice(5)
    check(
      !options.length || (options.length === 2 && options[0] === "--template"),
      "init <empty dir> <your.domain> [--template name]",
    )
    const template = options[1] ?? "blank"
    check(
      ["blank", "pulse", "gpu-wave", "gpu-noel", "game-pet", "scene"].includes(template),
      "--template blank|pulse|gpu-wave|gpu-noel|game-pet|scene",
    )
    if (existsSync(source))
      check(readdirSync(source).length === 0, "Choose an empty project directory")
    else mkdirSync(source, { recursive: true })
    if (template === "game-pet") {
      const dir = join(here, "examples", "patrol-bot")
      const manifest = JSON.parse(read(join(dir, "manifest.json")))
      save(join(source, "manifest.json"), JSON.stringify({ ...manifest, id: destination }, null, 2))
      for (const file of ["widget.tsx", "gpu.json", "assets/robot.png", "model-info.json"])
        save(join(source, file), readFileSync(join(dir, file)))
      projectTypes(source)
      return
    }
    if (template === "scene") {
      const dir = join(here, "examples", "scene"),
        manifest = JSON.parse(read(join(dir, "manifest.json")))
      save(join(source, "manifest.json"), JSON.stringify({ ...manifest, id: destination }, null, 2))
      for (const file of ["widget.tsx", "gpu.json", "assets/still.png", "demo.gltf", "scene.json"])
        save(join(source, file), readFileSync(join(dir, file)))
      projectTypes(source)
      return
    }
    if (template.startsWith("gpu-")) {
      const dir = join(here, "examples", template),
        manifest = JSON.parse(read(join(dir, "manifest.json")))
      save(join(source, "manifest.json"), JSON.stringify({ ...manifest, id: destination }, null, 2))
      for (const file of ["widget.tsx", "gpu.json", "assets/still.png"])
        save(join(source, file), readFileSync(join(dir, file)))
      save(join(source, "gpu-graph.mjs"), read(join(here, "src/gpu-graph.mjs")))
      save(
        join(source, "generate.mjs"),
        read(join(dir, "generate.mjs")).replace("../../src/gpu-graph.mjs", "./gpu-graph.mjs"),
      )
      projectTypes(source)
      return
    }
    const example = join(here, "examples", "pulse")
    if (template === "blank") {
      const blank = {
        id: destination,
        name: "我的组件",
        kind: "widget",
        entry: "widget.tsx",
        version: "1.0.0",
        permissions: [],
        requires: [],
      }
      save(join(source, "manifest.json"), JSON.stringify(blank, null, 2))
    } else {
      const m = JSON.parse(read(join(example, "manifest.json")))
      save(
        join(source, "manifest.json"),
        JSON.stringify({ ...m, id: destination, name: "我的仪表盘" }, null, 2),
      )
    }
    save(
      join(source, "widget.tsx"),
      template === "blank"
        ? 'import {widget} from "@kong/widget"\nexport default widget({size:[240,120]},()=> <panel class="p-4 bg-[#152337] rounded-2xl"><text>我的组件</text></panel>)\n'
        : read(join(example, "widget.tsx")),
    )
    projectTypes(source)
    return
  }
  if (command === "profile") {
    const pack = await bundle(source)
    const args = process.argv.slice(4)
    const take = (flag) => {
      const i = args.indexOf(flag)
      if (i < 0) return
      const value = args.splice(i, 2)[1]
      check(value, "Missing " + flag)
      return value
    }
    const out = take("--out"),
      matrix = args.includes("--matrix"),
      count = Number(take("--instances") ?? 1),
      frames = Number(take("--frames") ?? 60)
    check(
      Number.isInteger(count) &&
        count >= 1 &&
        count <= 20 &&
        Number.isInteger(frames) &&
        frames >= 1 &&
        frames <= 600 &&
        args.every((a) => ["--json", "--matrix"].includes(a)),
      "profile <project> [--matrix] [--instances 1–20] [--frames 1–600] [--out report.json]",
    )
    const temporary = mkdtempSync(join(tmpdir(), "kong-profile-")),
      results = []
    try {
      const file = join(temporary, "profile.kong")
      writeFileSync(file, JSON.stringify(pack))
      for (const n of matrix ? [1, 5, 10, 20] : [count])
        for (const mode of ["static", "data", "animation", "hidden"]) {
          const result = spawnSync(
            resolve(bin, "KongPluginBenchmark.exe"),
            [file, String(n), String(frames), mode],
            { encoding: "utf8", windowsHide: true, timeout: 120000 },
          )
          check(result.status === 0, result.stderr || result.error || "Benchmark failed")
          const row = JSON.parse(result.stdout)
          if (process.env.KONG_WIDGET_BACKEND === "vello")
            row.backend = result.stderr.includes("KONG_VELLO_DRAW")
              ? "vello+direct2d"
              : "direct2d-fallback"
          results.push(row)
        }
    } finally {
      rmSync(temporary, { recursive: true, force: true })
    }
    const report = {
      id: pack.manifest.id,
      sdkVersion: contract.sdkVersion,
      packageIntegrity: pack.integrity,
      environment: {
        platform: process.platform,
        release: release(),
        cpu: cpus()[0]?.model,
        arch: process.arch,
        node: process.version,
      },
      results,
    }
    if (out) save(out, JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report))
    return
  }
  if (command === "dev") {
    check(source, "dev <project>")
    const { develop } = await import("./src/dev.mjs")
    const args = process.argv.slice(4)
    let overlay
    if (args.length) {
      check(
        args.length === 4 &&
          args[0] === "--profile" &&
          args[2] === "--instance" &&
          /^[1-4]$/.test(args[3]),
        "dev <project> --profile <profile> --instance 1..4",
      )
      const { id } = JSON.parse(read(join(source, "manifest.json")))
      check(validId(id), "Invalid development package ID")
      const dir = join(resolve(args[1]), "Plugins"),
        installed = join(dir, id + ".kong"),
        instance = join(dir, `${id}.${args[3]}.json`)
      for (const path of [dir, installed, instance, instance + ".dev"]) noLinks(path)
      const pack = validate(JSON.parse(read(installed)))
      check(
        pack.manifest.id === id &&
          pack.manifest.kind === "widget" &&
          existsSync(instance) &&
          !existsSync(instance + ".dev"),
        "Choose an installed instance without an active dev session",
      )
      overlay = { id, path: instance + ".dev", permissions: pack.manifest.permissions }
    }
    await develop(source, bin, {
      overlay,
      report: jsonOutput
        ? (event, message, failed) =>
            print(
              JSON.stringify({
                protocol: 1,
                command,
                event,
                ok: !failed,
                ...(failed ? { error: diagnostic(Error(message)) } : { result: { message } }),
              }),
            )
        : undefined,
    })
    return
  }
  if (command === "test") {
    const args = process.argv.slice(4),
      options = {}
    const take = (flag) => {
      const i = args.indexOf(flag)
      if (i < 0) return
      const value = args.splice(i, 2)[1]
      check(value, "Missing " + flag)
      return value
    }
    const out = take("--out"),
      baseline = take("--baseline"),
      matrix = take("--scenarios")
    check(
      out && args.every((a) => ["--matrix", "--json"].includes(a)),
      "test <project> --matrix --out <evidence-directory> [--baseline <directory>] [--scenarios <json>]",
    )
    const pack = await bundle(source)
    if (baseline) options.baseline = baseline
    if (matrix) {
      const text = read(matrix)
      check(Buffer.byteLength(text) <= 262144, "Matrix fixture exceeds 256 KiB")
      options.scenarios = JSON.parse(text)
    }
    const { runMatrix } = await import("./src/matrix.mjs")
    const report = runMatrix(pack, bin, out, save, options)
    console.log(JSON.stringify(report))
    if (!report.pass) process.exitCode = 1
    return
  }
  if (command === "simulate") {
    const pack = await bundle(source)
    const args = process.argv.slice(4)
    const option = (name, fallback) => {
      const i = args.indexOf(name)
      return i < 0 ? fallback : args.splice(i, 2)[1]
    }
    const event = option("--event", "mouse-enter"),
      out = option("--out"),
      raw = option("--frames", "0,100,200,400,800")
    check(
      out &&
        raw &&
        /^[0-9]{1,8}(,[0-9]{1,8}){0,31}$/.test(raw) &&
        ["mouse-enter", "double-press", "mount"].includes(event),
      "simulate <project> --event mouse-enter|double-press|mount --frames 0,100,200 --out <directory>",
    )
    const frames = raw.split(",").map(Number),
      layout = layoutOptions(pack, args)
    check(
      !args.length && frames.every((n, i) => n <= 86400000 && (!i || n > frames[i - 1])),
      "Expected increasing frame times",
    )
    const { preview } = await import("./src/preview.mjs")
    const results = frames.map((at) => {
      const path = join(resolve(out), `${event}-${at}.png`)
      const report = preview(pack, bin, path, save, [], undefined, layout, undefined, undefined, {
        at,
        event,
        log: false,
      })
      return { at, path, layout: report }
    })
    const report = { id: pack.manifest.id, event, frames: results }
    save(join(resolve(out), "report.json"), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report))
    return
  }
  if (command === "preview" || command === "capture") {
    const { preview } = await import("./src/preview.mjs")
    const args = process.argv.slice(4)
    const denied = []
    const option = args.indexOf("--deny")
    if (option !== -1) {
      check(args[option + 1], "--deny cpu,memory,gpu")
      const names = args.splice(option, 2)[1].split(",")
      for (const name of names) {
        const field = [
          ...fields,
          ...actions.map((a) => ({ ...a, group: a.group + "-control" })),
        ].find((f) => f.group === name)
        check(field, "Unknown field group " + name)
        denied.push(field)
      }
    }
    const captureOptions = {}
    if (command === "capture" && args.includes("--transparent")) {
      check(!args.includes("--background"), "Choose --transparent or --background")
      args.splice(args.indexOf("--transparent"), 1)
      captureOptions.transparent = true
    }
    const themeIndex = args.indexOf("--theme")
    if (themeIndex !== -1) {
      const { validateTheme } = await import("./src/theme.js")
      captureOptions.theme = validateTheme(JSON.parse(read(args.splice(themeIndex, 2)[1])))
    }
    for (const flag of ["--at", "--background", "--samples", "--fixture", "--event"]) {
      const index = args.indexOf(flag)
      if (index < 0) continue
      check(command === "capture" && args[index + 1], "capture " + flag + " requires a value")
      const value = args.splice(index, 2)[1]
      if (flag === "--fixture") {
        check(
          ["normal", "missing", "recovery"].includes(value) && !captureOptions.samples,
          "Choose normal, missing or recovery, or provide --samples",
        )
        captureOptions.fixture = value
        if (value !== "normal") {
          const properties = fields.flatMap((f) => [
            [f.group, f.fixture],
            ...(f.properties ?? []).map((p) => [p.wire, p.fixture]),
          ])
          captureOptions.samples = [
            { time: 0, data: Object.fromEntries(properties.map(([k]) => [k, null])) },
          ]
          if (value === "recovery")
            captureOptions.samples.push({ time: 1000, data: Object.fromEntries(properties) })
        }
      } else if (flag === "--event") {
        check(["double-press", "mouse-enter", "mount"].includes(value), "Unsupported capture event")
        captureOptions.event = value
      } else if (flag === "--at") {
        check(/^\d{1,8}$/.test(value), "--at requires milliseconds up to 86400000")
        captureOptions.at = Number(value)
        check(captureOptions.at <= 86400000, "--at exceeds 24 hours")
      } else if (flag === "--background") {
        check(/^#?[0-9a-f]{6}$/i.test(value), "--background requires RRGGBB")
        captureOptions.background = value
      } else {
        const bytes = read(value)
        check(Buffer.byteLength(bytes) <= 32768, "Sample fixture exceeds 32 KiB")
        captureOptions.samples = JSON.parse(bytes)
      }
    }
    let wheel, keys
    const wheelIndex = args.indexOf("--wheel")
    if (wheelIndex !== -1) {
      check(
        command === "capture" && /^\d{1,4},\d{1,4},-?\d{1,4}$/.test(args[wheelIndex + 1]),
        "capture --wheel x,y,deltaY",
      )
      wheel = args.splice(wheelIndex, 2)[1].split(",").map(Number)
    }
    const keyIndex = args.indexOf("--keys")
    if (keyIndex !== -1) {
      check(command === "capture" && args[keyIndex + 1], "capture --keys Tab,ArrowDown,Enter")
      keys = args.splice(keyIndex, 2)[1].split(",")
      check(keys.length <= 16, "At most 16 keys per capture")
    }
    let press
    const index = args.indexOf("--press")
    if (index !== -1) {
      check(
        command === "capture" && /^\d{1,4},\d{1,4}$/.test(args[index + 1]),
        "capture --press x,y",
      )
      press = args.splice(index, 2)[1].split(",").map(Number)
      const again = args.indexOf("--press")
      if (again !== -1) {
        check(/^\d{1,4},\d{1,4}$/.test(args[again + 1]), "capture --press x,y")
        captureOptions.secondPress = args.splice(again, 2)[1].split(",").map(Number)
      }
    }
    const pack = await bundle(source)
    const layout = command === "capture" ? layoutOptions(pack, args) : undefined
    if (args[0] === "--out") args.shift()
    const output = args[0]
    if (command === "capture")
      check(
        args.length === 1 && output?.toLowerCase().endsWith(".png"),
        "capture <project> --out <preview.png> [--size 400x190] [--dpi 144]",
      )
    else check(!args.length, "preview <project> [--deny cpu]")
    if (press)
      check(layout && press[0] < layout.width && press[1] < layout.height, "Press outside widget")
    if (wheel)
      check(
        layout &&
          wheel[0] < layout.width &&
          wheel[1] < layout.height &&
          wheel[2] &&
          Math.abs(wheel[2]) <= 4096,
        "Invalid wheel position or deltaY",
      )
    if (keys) check(layout, "--keys requires capture")
    preview(
      pack,
      bin,
      command === "capture" ? output : null,
      save,
      denied,
      press,
      layout,
      wheel,
      keys,
      captureOptions,
    )
    return
  }
  if (["pack", "check", "inspect", "header"].includes(command)) {
    const pack = await bundle(source)
    if (pack.gpu) preflight(pack)
    const bytes = JSON.stringify(pack)
    if (command === "check" || command === "inspect") {
      if (pack.manifest.kind === "theme") {
        console.log(JSON.stringify({ id: pack.manifest.id, theme: pack.theme }))
        return
      }
      const options = process.argv.slice(4)
      const host =
        destination && !destination.startsWith("--")
          ? options.shift()
          : join(bin, "KongPluginHost.exe")
      const nativeLayout = options.includes("--layout") ? layoutOptions(pack, options) : undefined
      check(
        options.every((option) => ["--json", "--layout"].includes(option)),
        "check <project> [--json] [--layout [--size 400x190] [--dpi 144]]",
      )
      const [width, height] = nativeLayout
        ? [nativeLayout.width, nativeLayout.height]
        : (pack.size ?? [400, 190])
      const events = ["mount", "update", "update", "enter", "leave", "click"]
      const frames = events.map((event, i) => {
        const data = Object.fromEntries(
          fields
            .filter((f) => pack.manifest.permissions.includes(f.permission))
            .flatMap((f) => [
              [f.group, f.group === "cpu" && i === 0 ? null : f.fixture],
              ...(f.properties ?? []).map((p) => [p.wire, p.fixture]),
            ]),
        )
        return JSON.stringify({ event, width, height, data })
      })
      const handshake = [
        JSON.stringify({
          hello: contract.protocol,
          apiVersion: contract.apiVersion,
          allowed: 0x3fffffff,
        }),
      ]
      const result = spawnSync(resolve(host), [], {
        input: [...handshake, JSON.stringify(launchPackage(pack)), ...frames, ""].join("\n"),
        encoding: "utf8",
        timeout: 5000,
        windowsHide: true,
      })
      check(result.status === 0, result.stderr || result.error || "Plugin host failed")
      const replies = result.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
      const runtime = replies.shift()
      check(
        runtime?.protocol === contract.protocol &&
          runtime.apiVersion === contract.apiVersion &&
          (pack.manifest.requires ?? []).every((feature) => runtime.features.includes(feature)),
        "Incompatible KongPluginHost",
      )
      check(replies.length === events.length && replies[0][1]?.length, "No frames")
      let layout
      if (nativeLayout) {
        const { preview } = await import("./src/preview.mjs")
        layout = preview(pack, dirname(resolve(host)), null, save, [], undefined, nativeLayout)
        if (layout.warnings.length) process.exitCode = 1
      }
      if (command === "inspect" || jsonOutput) {
        console.log(
          JSON.stringify({
            id: pack.manifest.id,
            layout,
            frames: replies.map(([animating, ops, mask, paint], i) => ({
              event: events[i],
              animating,
              ops,
              paint,
              reads: fields
                .filter((f) => mask & (1 << (f.id - 1)))
                .map((f) => "kong." + f.group + "." + f.name),
            })),
          }),
        )
        return
      }
      console.log(replies.map(([animating, ops]) => ({ animating, commands: ops?.length ?? 0 })))
      if (layout) console.log(layout)
    } else if (command === "header") {
      // The compiled TSX exceeds the MSVC string literal limit. Embed its UTF-8 bytes.
      const data = Buffer.from(bytes + "\0")
        .toString("hex")
        .match(/.{1,64}/g)
      const rows = data.map((row) =>
        row
          .match(/../g)
          .map((byte) => "0x" + byte)
          .join(","),
      )
      save(
        destination,
        `#pragma once\ninline constexpr unsigned char BundledWidgetFixture[] = {\n${rows.join(",\n")}\n};\n`,
      )
    } else
      save(
        (destination === "--out" ? process.argv[5] : destination) || pack.manifest.id + ".kong",
        bytes,
      )
    console.log(pack.manifest.id, pack.manifest.version)
    return
  }
  check(
    destination && source && ["install", "rollback", "uninstall"].includes(command),
    "pack <project> <out.kong> | check <project> <host.exe> | install <file.kong> <profile> | rollback/uninstall <id> <profile>",
  )
  const base = join(resolve(destination), "Plugins")
  noLinks(base)
  const pack = command === "install" ? validate(JSON.parse(read(source))) : null
  const id = pack?.manifest.id ?? source
  check(
    validId(id) && !id.startsWith("kong."),
    "Use your own reverse domain id. kong.* is reserved",
  )
  const file = join(base, id + ".kong"),
    previous = file + ".previous"
  if (pack) {
    preflight(pack)
    if (existsSync(file)) {
      const old = read(file)
      if (old === JSON.stringify(pack)) return
      const current = validate(JSON.parse(old)).manifest
      const version = (v) => v.split(".").reduce((a, b) => a * 100000 + Number(b), 0)
      check(
        current.apiVersion === pack.manifest.apiVersion &&
          current.slot === pack.manifest.slot &&
          current.id === id &&
          version(current.version) < version(pack.manifest.version),
        "Upgrades must keep the same API and increase the version",
      )
      check(
        pack.manifest.permissions.every((p) => current.permissions.includes(p)) ||
          process.argv.includes("--allow-new-permissions"),
        "Review added data permissions and pass --allow-new-permissions to accept",
      )
      save(previous, old)
    } else if (existsSync(base))
      check(readdirSync(base).filter((n) => n.endsWith(".kong")).length < 15, "Plugin limit")
    save(file, JSON.stringify(pack))
  } else if (command === "rollback") {
    const old = validate(JSON.parse(read(previous)))
    check(old.manifest.id === id, "Wrong plugin id")
    const current = validate(JSON.parse(read(file)))
    check(
      old.manifest.permissions.every((p) => current.manifest.permissions.includes(p)) ||
        process.argv.includes("--allow-new-permissions"),
      "Rollback adds data permissions. Review and pass --allow-new-permissions",
    )
    preflight(old)
    save(file, JSON.stringify(old))
    unlinkSync(previous)
  } else {
    if (existsSync(file)) unlinkSync(file)
    if (existsSync(previous)) unlinkSync(previous)
  }
  console.log(command, id, "· Restart Kongdesktop to refresh the catalog")
}
const logs = []
const print = console.log.bind(console)
if (jsonOutput && command !== "dev")
  console.log = (...args) => logs.push(args.map(String).join(" "))
try {
  const value = await main()
  if (jsonOutput && command !== "dev") {
    const parsed = logs.map((raw) => {
      try {
        return JSON.parse(raw)
      } catch {
        return raw
      }
    })
    const result =
      value ?? (parsed.length === 1 ? parsed[0] : parsed.length ? parsed : { source, destination })
    const ok = !process.exitCode
    print(
      JSON.stringify({
        protocol: 1,
        ok,
        command,
        result,
        ...(!ok && {
          error: {
            code: "VALIDATION_FAILED",
            message: "Validation reported failures",
            suggestion: "查看 result 中的诊断和截图。",
          },
        }),
      }),
    )
  }
} catch (e) {
  process.exitCode = 1
  if (jsonOutput) print(JSON.stringify({ protocol: 1, ok: false, command, error: diagnostic(e) }))
  console.error(e.message)
}
