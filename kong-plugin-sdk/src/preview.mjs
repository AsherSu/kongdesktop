import { spawnSync } from "node:child_process"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs"
import { PNG } from "pngjs"

// KongPluginPreview writes top-down 32-bit BGRA pixels in premultiplied alpha.
function png(bytes, transparent) {
  const width = bytes.readInt32LE(18),
    height = -bytes.readInt32LE(22)
  const offset = bytes.readUInt32LE(10)
  if (
    bytes.toString("ascii", 0, 2) !== "BM" ||
    width <= 0 ||
    height <= 0 ||
    bytes.readUInt16LE(28) !== 32 ||
    bytes.length !== offset + width * height * 4
  )
    throw Error("Unexpected preview bitmap")
  const image = new PNG({ width, height })
  for (let i = 0; i < image.data.length; i += 4) {
    const alpha = transparent ? bytes[offset + i + 3] : 255
    for (let c = 0; c < 3; c++)
      image.data[i + c] = alpha
        ? Math.min(255, Math.round((bytes[offset + i + 2 - c] * 255) / alpha))
        : 0
    image.data[i + 3] = alpha
  }
  return PNG.sync.write(image)
}

// Use DIPs for both the text metrics and the layout box. Only the bitmap
// scales with DPI. Intentional ellipsis is reported separately from clipping.
function layoutReport(stdout, { width, height, dpi }) {
  const labels = JSON.parse(stdout)
  if (!Array.isArray(labels)) throw Error("Missing native label measurements")
  const warnings = []
  for (const [index, line] of labels.entries()) {
    const warn = (reason) => warnings.push({ index, reason, text: line.text })
    if (!line.width || !line.height) warn("empty-box")
    else if (!line.naturalHeight) warn("measurement-failed")
    else {
      if (line.naturalWidth > line.width + 0.01 && !line.trimmed) warn("width")
      if ((line.requiredHeight ?? line.naturalHeight) > line.height + 0.01) warn("height")
    }
    const [x, y, w, h] = line.clip ?? [line.x, line.y, line.width, line.height]
    if (
      Math.max(x, line.x) < -0.01 ||
      Math.max(y, line.y) < -0.01 ||
      Math.min(x + w, line.x + line.width) > width + 0.01 ||
      Math.min(y + h, line.y + line.height) > height + 0.01
    )
      warn("viewport")
  }
  for (const line of labels)
    for (const key of Object.keys(line))
      if (typeof line[key] === "number") line[key] = Math.round(line[key] * 100) / 100
  return { width, height, dpi, labels, warnings }
}

const virtualKeys = new Map(
  Object.entries({
    Tab: 9,
    "Shift+Tab": 0x109,
    Enter: 13,
    Space: 32,
    Escape: 27,
    PageUp: 33,
    PageDown: 34,
    End: 35,
    Home: 36,
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
  }),
)
export function preview(
  pack,
  bin,
  out,
  save,
  denied = [],
  press,
  layout,
  wheel,
  keys,
  options = {},
) {
  const temp = mkdtempSync(join(tmpdir(), "kong-preview-"))
  try {
    const file = join(temp, "preview.kong"),
      bitmap = join(temp, "preview.bmp")
    writeFileSync(file, JSON.stringify(pack))
    const args = [file]
    if (denied.length)
      args.push("--deny", String(denied.reduce((mask, f) => mask | (1 << (f.id - 1)), 0)))
    if (layout)
      args.push("--layout", String(layout.width), String(layout.height), String(layout.dpi))
    if (options.at !== undefined) args.push("--at", String(options.at))
    if (options.transparent) args.push("--transparent")
    if (options.background) args.push("--background", options.background.replace(/^#/, ""))
    if (options.samples) {
      const fixture = join(temp, "samples.json")
      writeFileSync(fixture, JSON.stringify(options.samples))
      args.push("--samples", fixture)
    }
    if (options.theme) args.push("--theme", JSON.stringify(options.theme))
    if (options.event && options.event !== "mount") args.push("--event", options.event)
    if (wheel) args.push("--wheel", ...wheel.map(String))
    for (const key of keys ?? []) {
      if (!virtualKeys.has(key)) throw Error("Unsupported navigation key: " + key)
      args.push("--key", String(virtualKeys.get(key)))
    }
    if (press) args.push("--press", ...press.map(String))
    if (options.secondPress) args.push("--press", ...options.secondPress.map(String))
    if (out || layout) args.push(bitmap)
    const result = spawnSync(resolve(bin, "KongPluginPreview.exe"), args, {
      encoding: "utf8",
      windowsHide: !!(out || layout),
      timeout:
        out || layout ? (process.env.KONG_WIDGET_BACKEND === "vello" ? 60000 : 10000) : undefined,
    })
    if (result.status !== 0) throw Error(result.stderr || result.error || "Preview failed")
    const report = layout ? layoutReport(result.stdout, layout) : undefined
    if (report && process.env.KONG_WIDGET_BACKEND === "vello")
      report.backend = result.stderr.includes("KONG_VELLO_DRAW")
        ? "vello+direct2d"
        : "direct2d-fallback"
    if (out) {
      save(out, png(readFileSync(bitmap), options.transparent))
      if (options.log !== false)
        console.log(
          JSON.stringify({
            id: pack.manifest.id,
            fixture: options.fixture ?? (options.samples ? "custom" : "normal"),
            event: options.event,
            wheel,
            keys,
            press,
            denied: denied.map((f) => f.group),
            path: resolve(out),
            layout: report,
          }),
        )
    }
    return report
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
