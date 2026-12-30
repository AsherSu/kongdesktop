import {
  openSync,
  closeSync,
  writeFileSync,
  readFileSync,
  existsSync,
  unlinkSync,
  renameSync,
  watch,
  mkdtempSync,
  rmSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawn, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

// Rebuild only this project's source and assets. A failed rebuild preserves the
// previous preview. An explicit instance target uses a temporary sidecar and leaves the installed package intact.
export async function develop(
  project,
  bin,
  {
    previewExecutable = resolve(bin, "KongPluginPreview.exe"),
    previewArgs = [],
    stopSignal,
    report,
    overlay,
  } = {},
) {
  const notify = (event, message, failed = false) => {
    if (report) report(event, message, failed)
    else (failed ? console.error : console.log)(message)
  }
  const cli = fileURLToPath(new URL("../cli.mjs", import.meta.url))
  const directory = mkdtempSync(join(tmpdir(), "kong-dev-")),
    file = join(directory, "preview.kong")
  let lastOverlay
  let preview,
    timer,
    building = false,
    pending = false,
    stopping = false,
    finish
  const stopped = new Promise((resolve) => {
    finish = resolve
  })
  const running = (child) => child && child.exitCode === null && child.signalCode === null
  async function stopPreview() {
    const child = preview
    if (!running(child)) return
    const exited = new Promise((resolve) => child.once("exit", resolve))
    child.kill()
    await exited
  }
  async function build() {
    if (building) {
      pending = true
      return
    }
    building = true
    try {
      const result = spawnSync(process.execPath, [cli, "pack", resolve(project), "--out", file], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 15000,
      })
      if (result.status !== 0) {
        notify("build", result.stderr || "Build failed", true)
        return
      }
      const verified = spawnSync(resolve(bin, "KongPluginPreview.exe"), [file, "--verify"], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 10000,
      })
      if (verified.status !== 0) {
        notify("verify", verified.stderr || "Native preview preflight failed", true)
        return
      }
      if (overlay) {
        const bytes = readFileSync(file, "utf8"),
          p = JSON.parse(bytes).manifest
        if (
          p.id !== overlay.id ||
          p.kind !== "widget" ||
          !p.permissions.every((key) => overlay.permissions.includes(key))
        )
          return notify("build", "Instance ID or permissions changed", true)
        if (existsSync(overlay.path) && readFileSync(overlay.path, "utf8") !== lastOverlay)
          throw Error("Instance already has a dev session")
        const pending = overlay.path + "." + process.pid + ".pending"
        const fd = openSync(pending, "wx")
        try {
          writeFileSync(fd, bytes)
        } finally {
          closeSync(fd)
        }
        try {
          renameSync(pending, overlay.path)
        } catch (e) {
          unlinkSync(pending)
          throw e
        }
        lastOverlay = bytes
        notify("rebuilt", "Updated instance " + overlay.id)
        return
      }
      await stopPreview()
      if (stopping) return
      preview = spawn(previewExecutable, [...previewArgs, file], {
        windowsHide: true,
        stdio: ["ignore", report ? "ignore" : "inherit", "inherit"],
      })
      preview.on("error", (error) => notify("preview", error.message, true))
      notify("rebuilt", "Preview rebuilt " + new Date().toISOString())
    } catch (e) {
      notify("build", e.message, true)
    } finally {
      building = false
      if (pending && !stopping) {
        pending = false
        await build()
      }
    }
  }
  const watcher = watch(resolve(project), { recursive: true }, (_, filename) => {
    const name = String(filename ?? "").replaceAll("\\", "/")
    if (
      !["widget.tsx", "manifest.json", "gpu.json", "LICENSE", "source-info.json"].includes(name) &&
      !name.startsWith("assets/") &&
      !name.startsWith("src/")
    )
      return
    clearTimeout(timer)
    timer = setTimeout(() => {
      void build()
    }, 250)
  })
  const stop = () => {
    stopping = true
    watcher.close()
    clearTimeout(timer)
    finish()
  }
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  stopSignal?.addEventListener("abort", stop, { once: true })
  try {
    await build()
    notify("watching", "Watching " + resolve(project) + " · Ctrl+C stops the preview")
    if (stopSignal?.aborted) stop()
    await stopped
    await stopPreview()
  } finally {
    process.removeListener("SIGINT", stop)
    process.removeListener("SIGTERM", stop)
    stopSignal?.removeEventListener("abort", stop)
    watcher.close()
    clearTimeout(timer)
    if (
      overlay &&
      lastOverlay &&
      existsSync(overlay.path) &&
      readFileSync(overlay.path, "utf8") === lastOverlay
    )
      unlinkSync(overlay.path)
    rmSync(directory, { recursive: true, force: true })
  }
}
