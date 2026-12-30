import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, mkdirSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

test("MCP uses the real CLI and confines creation, reads and writes to its workspace", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "kong-mcp-"))
  const outside = mkdtempSync(join(tmpdir(), "kong-mcp-outside-"))
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("./mcp.mjs", import.meta.url)), "--workspace", root],
    stderr: "pipe",
  })
  const client = new Client({ name: "kong-test", version: "1.0.0" })
  t.after(async () => {
    await client.close()
    rmSync(root, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  })
  await client.connect(transport)
  const tools = (await client.listTools()).tools.map((t) => t.name)
  assert.ok(
    tools.includes("kong_capture") && tools.includes("kong_test") && tools.includes("kong_profile"),
  )
  assert.ok(!tools.includes("kong_install"))
  const call = (name, args = {}) => client.callTool({ name, arguments: args })
  const parse = (r) => JSON.parse(r.content.find((c) => c.type === "text").text)
  assert.equal(parse(await call("kong_capabilities")).contract.apiVersion, 2)
  const [pixel] = parse(await call("kong_skills", { query: "像素风" }))
  assert.equal(pixel.name, "pixelcore")
  assert.equal(parse(await call("kong_skills", { id: pixel.id })).repository, "xikhar/pixelcore")
  assert.ok((await call("kong_skills", { id: "../GUIDE.md" })).isError)
  assert.ok(!(await call("kong_create", { project: "card", id: "dev.test.mcp" })).isError)
  const source = await call("kong_read", { project: "card", file: "widget.tsx" })
  assert.match(parse(source).text, /@kong\/widget/)
  assert.ok(
    !(
      await call("kong_write", {
        project: "card",
        file: "src/format.ts",
        text: 'export const label="test"',
      })
    ).isError,
  )
  assert.match(
    parse(await call("kong_read", { project: "card", file: "src/format.ts" })).text,
    /label/,
  )
  assert.ok(
    (await call("kong_write", { project: "card", file: "../../outside.txt", text: "bad" })).isError,
  )
  assert.ok((await call("kong_read", { project: "../escape", file: "widget.tsx" })).isError)
  symlinkSync(outside, join(root, "card/linked"), "junction")
  assert.ok((await call("kong_read", { project: "card/linked", file: "widget.tsx" })).isError)
  const list = parse(await call("kong_list"))
  assert.equal(list.projects[0].manifest.id, "dev.test.mcp")
})
