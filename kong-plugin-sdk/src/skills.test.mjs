import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { searchSkills, readSkill } from "./skills.mjs"

test("every available upstream entry resolves to its pinned bytes", () => {
  const entries = searchSkills()
  assert.ok(entries.length > 0)
  assert.equal(
    new Set(entries.map((s) => s.name.toLowerCase())).size,
    entries.length,
    "skill catalog must not contain duplicate names",
  )
  for (const { id } of entries) {
    const skill = readSkill(id)
    assert.match(skill.revision, /^[a-f0-9]{40}$/)
    assert.ok(skill.text.trim(), id)
  }
  assert.throws(() => readSkill("../README.md"), /Unknown skill/)
})

test("skill names resolve to one canonical repository", () => {
  const matches = searchSkills("impeccable").filter((s) => s.name === "impeccable")
  assert.equal(matches.length, 1)
  assert.equal(matches[0].repository, "pbakaus/impeccable")
  assert.ok(searchSkills("kubai-icons").every((s) => s.name === "kubai-icons"))
})

test("CLI routes combined Chinese queries and reads the selected original", () => {
  const cli = fileURLToPath(new URL("../cli.mjs", import.meta.url))
  const run = (...args) =>
    JSON.parse(execFileSync(process.execPath, [cli, "skills", ...args, "--json"])).result
  const results = run("工业风 仪表盘")
  assert.equal(results[0].name, "nothing-design")
  assert.ok(results.some((s) => s.name === "dashboard-design"))
  assert.equal(run("--read", results[0].id).text, readSkill(results[0].id).text)
  assert.deepEqual(searchSkills("unknown-visual-skill-999"), [])
})
