import { readFileSync, existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { platform, release, arch, cpus } from "node:os"
import { PNG } from "pngjs"
import { preview } from "./preview.mjs"
import fields from "../schema/fields.json" with { type: "json" }
import actions from "../schema/actions.json" with { type: "json" }

const providers = [...fields, ...actions.map((a) => ({ ...a, group: a.group + "-control" }))]
const groups = providers.map((f) => f.group)
function delta(actual, baseline) {
  const a = PNG.sync.read(readFileSync(actual)),
    b = PNG.sync.read(readFileSync(baseline))
  if (a.width !== b.width || a.height !== b.height) return { pass: false, reason: "dimensions" }
  let changed = 0,
    max = 0
  for (let i = 0; i < a.data.length; i += 4) {
    let error = 0
    for (let c = 0; c < 4; c++) error = Math.max(error, Math.abs(a.data[i + c] - b.data[i + c]))
    max = Math.max(max, error)
    if (error > 2) changed++
  }
  return {
    pass: changed / (a.width * a.height) <= 0.001,
    changed,
    pixels: a.width * a.height,
    maxChannelError: max,
  }
}
export function runMatrix(pack, bin, directory, save, { baseline, scenarios } = {}) {
  const [width, height] = pack.size
  scenarios ??= [
    ...[
      [width, height],
      [240, 240],
      [80, 80],
    ].flatMap(([w, h], size) =>
      [96, 144, 192].flatMap((dpi) =>
        ["0b1220", "edf2f7"].map((background) => ({
          name: `size-${size}-${dpi}-${background}`,
          width: w,
          height: h,
          dpi,
          background,
        })),
      ),
    ),
    ...pack.manifest.permissions
      .map((p) => providers.find((f) => f.permission === p).group)
      .map((group) => ({
        name: "denied-" + group,
        width,
        height,
        dpi: 96,
        denied: [group],
      })),
  ]
  if (!Array.isArray(scenarios) || scenarios.length < 1 || scenarios.length > 64)
    throw Error("Matrix requires 1–64 scenarios")
  const results = []
  for (const scenario of scenarios) {
    if (
      !scenario ||
      !/^[a-z0-9_-]{1,64}$/.test(scenario.name) ||
      results.some((r) => r.name === scenario.name) ||
      ![scenario.width, scenario.height].every(
        (n) => Number.isInteger(n) && n >= 80 && n <= 2048,
      ) ||
      !Number.isInteger(scenario.dpi) ||
      scenario.dpi < 96 ||
      scenario.dpi > 384 ||
      (scenario.background && !/^#?[0-9a-f]{6}$/i.test(scenario.background)) ||
      !Array.isArray(scenario.denied ?? []) ||
      (scenario.denied ?? []).some((g) => !groups.includes(g))
    )
      throw Error("Invalid matrix scenario")
    const file = join(resolve(directory), scenario.name + ".png")
    const denied = (scenario.denied ?? []).map((g) => ({
      group: g,
      id: providers.find((f) => f.group === g).id,
    }))
    const started = performance.now()
    try {
      const layout = preview(
        pack,
        bin,
        file,
        save,
        denied,
        scenario.press,
        scenario,
        scenario.wheel,
        scenario.keys,
        { ...scenario, log: false },
      )
      const reference = baseline ? join(resolve(baseline), scenario.name + ".png") : null
      const difference = reference
        ? existsSync(reference)
          ? delta(file, reference)
          : { pass: false, reason: "missing-baseline" }
        : undefined
      results.push({
        name: scenario.name,
        file,
        layout,
        difference,
        elapsedMs: Math.round(performance.now() - started),
        pass: layout.warnings.length === 0 && (!difference || difference.pass),
      })
    } catch (error) {
      results.push({
        name: scenario.name,
        file,
        pass: false,
        error: error.message,
        elapsedMs: Math.round(performance.now() - started),
      })
    }
  }
  const report = {
    id: pack.manifest.id,
    version: pack.manifest.version,
    environment: {
      platform: platform(),
      release: release(),
      arch: arch(),
      cpu: cpus()[0]?.model,
      node: process.version,
    },
    pass: results.every((r) => r.pass),
    results,
  }
  save(join(resolve(directory), "report.json"), JSON.stringify(report, null, 2))
  return report
}
