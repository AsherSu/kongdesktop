import test from "node:test"
import assert from "node:assert/strict"

const fresh = () => import("./storage.js?case=" + Math.random())
test("persistent state migrates, validates JSON and detaches saved objects", async () => {
  const state = await fresh()
  state.configureState({ version: 2, migrate: (old, from) => ({ count: old.count + from }) })
  state.restoreState({ version: 1, data: { count: 4 } })
  assert.equal(state.readState("count", 0), 5)
  state.writeState("count", 6)
  const saved = state.exportState()
  assert.deepEqual(saved, { version: 2, data: { count: 6 }, revision: 1 })
  saved.data.count = 999
  assert.equal(state.readState("count", 0), 6)
  for (const value of [
    NaN,
    Infinity,
    undefined,
    () => 1,
    new Date(),
    { bad: undefined },
    Array(2),
  ]) {
    assert.throws(() => state.writeState("bad", value))
  }
  assert.throws(() => state.writeState("big", "你".repeat(3000)), /8 KiB/)
  assert.throws(() => state.readState("__proto__", 0), /key/)
  assert.equal(state.readState("count", 0), 6)
})
test("state versions cannot be silently downgraded or migrated without a function", async () => {
  const state = await fresh()
  state.configureState({ version: 1 })
  assert.throws(() => state.restoreState({ version: 2, data: {} }), /version/)
  const migration = await fresh()
  migration.configureState({ version: 2 })
  assert.throws(() => migration.restoreState({ version: 1, data: {} }), /migration/)
})
