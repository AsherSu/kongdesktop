import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { resolve, relative, isAbsolute, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  realpathSync,
  lstatSync,
  existsSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
} from "node:fs"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { randomUUID } from "node:crypto"
import { validAssetPath, validateAssets } from "./src/assets.mjs"
import { validModulePath } from "./src/sources.mjs"
import { searchSkills, readSkill } from "./src/skills.mjs"
import contract from "./schema/contract.json" with { type: "json" }
import fields from "./schema/fields.json" with { type: "json" }

const args = process.argv.slice(2)
function option(name) {
  const index = args.indexOf(name)
  if (index < 0) return
  const value = args.splice(index, 2)[1]
  if (!value) throw Error("Missing " + name)
  return value
}
const rootArg = option("--workspace"),
  profileArg = option("--profile")
if (!rootArg || args.length)
  throw Error("mcp.mjs --workspace <existing-directory> [--profile <installation-directory>]")
const root = realpathSync(resolve(rootArg)),
  profile = profileArg ? resolve(profileArg) : undefined
const sdk = dirname(fileURLToPath(import.meta.url)),
  run = promisify(execFile)
function safe(path, { file = false } = {}) {
  if (typeof path !== "string" || !path || path.length > 512 || isAbsolute(path))
    throw Error("Use a workspace-relative path")
  const target = resolve(root, path),
    rel = relative(root, target)
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw Error("Path leaves the workspace")
  let current = root
  for (const segment of rel.split(/[\\/]/)) {
    if (!segment || segment.includes(":")) throw Error("Invalid path")
    current = join(current, segment)
    if (existsSync(current) && lstatSync(current).isSymbolicLink())
      throw Error("Symlinks are unsupported")
  }
  if (file && existsSync(target) && !lstatSync(target).isFile())
    throw Error("Expected a regular file")
  return target
}
function project(path) {
  const target = safe(path)
  for (const name of [
    "manifest.json",
    "widget.tsx",
    "LICENSE",
    "source-info.json",
    "settings.json",
    ".kong",
    "assets",
    "src",
  ])
    safe(join(path, name))
  return target
}
function content(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] }
}
async function cli(...args) {
  try {
    const result = await run(process.execPath, [join(sdk, "cli.mjs"), ...args], {
      cwd: root,
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 2 * 1024 * 1024,
    })
    const raw = result.stdout.trim()
    try {
      const value = JSON.parse(raw)
      if (value.protocol === 1 && typeof value.ok === "boolean") {
        if (!value.ok) throw Error(value.error.message)
        return JSON.stringify(value.result)
      }
    } catch (error) {
      if (error.name !== "SyntaxError") throw error
    }
    return raw
  } catch (error) {
    throw Error((error.stderr || error.message).slice(0, 8192))
  }
}
const server = new McpServer({ name: "kong-widget-local", version: contract.sdkVersion })
function tool(name, description, inputSchema, callback, readOnly = false) {
  server.registerTool(
    name,
    {
      description,
      inputSchema,
      annotations: {
        readOnlyHint: readOnly,
        destructiveHint: false,
        idempotentHint: readOnly,
        openWorldHint: false,
      },
    },
    async (args) => {
      try {
        return await callback(args)
      } catch (error) {
        return { ...content({ error: error.message }), isError: true }
      }
    },
  )
}
const path = z.string().min(1).max(512)
tool(
  "kong_skills",
  "Find bundled visual skills by style, task or name. Read one original SKILL.md by its returned id. No scripts run.",
  { query: z.string().max(512).optional(), id: path.optional() },
  async ({ query, id }) => content(id ? readSkill(id) : searchSkills(query)),
  true,
)
tool(
  "kong_capabilities",
  "Read supported widget features, nodes and data permissions.",
  {},
  async () => content({ contract, fields }),
  true,
)
tool(
  "kong_list",
  "List direct child widget projects and packaged widgets inside the workspace.",
  {},
  async () => {
    const projects = [],
      packages = []
    for (const entry of readdirSync(root, { withFileTypes: true }).slice(0, 512)) {
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory() && existsSync(join(root, entry.name, "manifest.json"))) {
        try {
          const file = safe(join(entry.name, "manifest.json"), { file: true })
          if (lstatSync(file).size <= 8192)
            projects.push({ path: entry.name, manifest: JSON.parse(readFileSync(file, "utf8")) })
        } catch {}
      }
      if (entry.isFile() && entry.name.endsWith(".kong")) packages.push(entry.name)
    }
    return content({ workspace: root, projects, packages, installationEnabled: !!profile })
  },
  true,
)
tool(
  "kong_create",
  "Create a widget project in an empty workspace-relative directory.",
  {
    project: path,
    id: z.string().max(64),
    template: z.enum(["blank", "pulse", "gpu-wave", "gpu-noel", "game-pet", "scene"]).optional(),
  },
  async (a) =>
    content({
      output: await cli("init", safe(a.project), a.id, "--template", a.template ?? "blank"),
    }),
)
tool(
  "kong_read",
  "Read an authored widget file, src module, manifest, license, source information or PNG asset.",
  { project: path, file: path },
  async (a) => {
    project(a.project)
    const allowed =
      ["widget.tsx", "manifest.json", "LICENSE", "source-info.json", "settings.json"].includes(
        a.file,
      ) ||
      validAssetPath(a.file) ||
      validModulePath(a.file)
    if (!allowed) throw Error("Unsupported project file")
    const file = safe(join(a.project, a.file), { file: true })
    if (
      lstatSync(file).size >
      (a.file.endsWith(".png")
        ? 262144
        : validModulePath(a.file)
          ? 16384
          : a.file === "LICENSE"
            ? 65536
            : 32768)
    )
      throw Error("File exceeds its size budget")
    const bytes = readFileSync(file)
    return a.file.endsWith(".png")
      ? { content: [{ type: "image", mimeType: "image/png", data: bytes.toString("base64") }] }
      : content({ file: a.file, text: bytes.toString("utf8") })
  },
  true,
)
tool(
  "kong_write",
  "Write one authored project file atomically. PNG content uses canonical base64.",
  { project: path, file: path, text: z.string().max(349528) },
  async (a) => {
    project(a.project)
    const image = validAssetPath(a.file)
    if (
      !image &&
      !validModulePath(a.file) &&
      !["widget.tsx", "manifest.json", "LICENSE", "source-info.json", "settings.json"].includes(
        a.file,
      )
    )
      throw Error("Unsupported project file")
    const bytes = image ? Buffer.from(a.text, "base64") : Buffer.from(a.text)
    if (image) validateAssets({ [a.file]: a.text })
    else if (
      bytes.length > (validModulePath(a.file) ? 16384 : a.file === "LICENSE" ? 65536 : 32768)
    )
      throw Error("Source file exceeds its budget")
    const file = safe(join(a.project, a.file), { file: true })
    mkdirSync(dirname(file), { recursive: true })
    const temporary = file + "." + randomUUID() + ".tmp"
    writeFileSync(temporary, bytes, { flag: "wx" })
    renameSync(temporary, file)
    return content({ file: a.file, bytes: bytes.length })
  },
)
tool(
  "kong_check",
  "Compile and inspect a project with simulated data. Optional layout validation uses the native renderer.",
  { project: path, layout: z.boolean().optional() },
  async (a) =>
    content(
      JSON.parse(
        await cli("check", project(a.project), "--json", ...(a.layout ? ["--layout"] : [])),
      ),
    ),
  true,
)
tool(
  "kong_capture",
  "Capture the native widget using fixed simulated data and return only its image and layout report.",
  {
    project: path,
    width: z.number().int().min(80).max(2048).optional(),
    height: z.number().int().min(80).max(2048).optional(),
    dpi: z.number().int().min(96).max(384).default(96),
    at: z.number().int().min(0).max(86400000).default(0),
    denied: z
      .array(z.enum([...fields.map((f) => f.group), "media-control"]))
      .max(8)
      .default([]),
  },
  async (a) => {
    const dir = project(a.project),
      out = safe(join(a.project, ".kong/evidence/preview.png"), { file: true })
    const args = ["capture", dir, "--out", out, "--dpi", String(a.dpi), "--at", String(a.at)]
    if (a.width || a.height) {
      if (!a.width || !a.height) throw Error("Supply both width and height")
      args.push("--size", `${a.width}x${a.height}`)
    }
    if (a.denied.length) args.push("--deny", a.denied.join(","))
    const report = JSON.parse(await cli(...args))
    return {
      content: [
        { type: "text", text: JSON.stringify(report) },
        { type: "image", mimeType: "image/png", data: readFileSync(out).toString("base64") },
      ],
    }
  },
)
tool(
  "kong_pack",
  "Build a source package at a workspace-relative output path.",
  { project: path, out: path },
  async (a) => {
    if (!a.out.endsWith(".kong")) throw Error("Package output must end in .kong")
    return content({
      output: await cli("pack", project(a.project), "--out", safe(a.out, { file: true })),
    })
  },
)
tool(
  "kong_edit",
  "Extract a source package into a new project. Provide a new ID to create a remix with preserved attribution.",
  { package: path, project: path, id: z.string().max(64).optional() },
  async (a) =>
    content({
      output: await cli(
        a.id ? "remix" : "edit",
        safe(a.package, { file: true }),
        safe(a.project),
        ...(a.id ? ["--id", a.id] : []),
      ),
    }),
)
tool(
  "kong_test",
  "Run the native visual matrix and save PNG evidence and report.json inside the selected project.",
  { project: path },
  async (a) => {
    const out = safe(join(a.project, ".kong/evidence/matrix"))
    return content(
      JSON.parse(await cli("test", project(a.project), "--matrix", "--out", out, "--json")),
    )
  },
)
tool(
  "kong_profile",
  "Measure the Direct2D baseline in isolated instances and save a performance report.",
  {
    project: path,
    instances: z.number().int().min(1).max(20).default(1),
    frames: z.number().int().min(1).max(600).default(60),
  },
  async (a) => {
    const out = safe(join(a.project, ".kong/evidence/performance.json"), { file: true })
    return content(
      JSON.parse(
        await cli(
          "profile",
          project(a.project),
          "--instances",
          String(a.instances),
          "--frames",
          String(a.frames),
          "--out",
          out,
          "--json",
        ),
      ),
    )
  },
)
if (profile) {
  tool(
    "kong_install",
    "Install a package into the explicitly configured local profile after native preflight.",
    { package: path, allowNewPermissions: z.boolean().default(false) },
    async (a) =>
      content({
        output: await cli(
          "install",
          safe(a.package, { file: true }),
          profile,
          ...(a.allowNewPermissions ? ["--allow-new-permissions"] : []),
        ),
      }),
  )
  tool(
    "kong_rollback",
    "Restore the previous package in the explicitly configured local profile.",
    { id: z.string().max(64), allowNewPermissions: z.boolean().default(false) },
    async (a) =>
      content({
        output: await cli(
          "rollback",
          a.id,
          profile,
          ...(a.allowNewPermissions ? ["--allow-new-permissions"] : []),
        ),
      }),
  )
}
await server.connect(new StdioServerTransport())
