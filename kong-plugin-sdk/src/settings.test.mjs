import test from "node:test"
import assert from "node:assert/strict"
import { validateSettings, slotSpec } from "./settings.mjs"
import { integrity, verifyIntegrity } from "./integrity.mjs"

const weather = {
  version: 1,
  groups: [
    {
      title: "Weather",
      fields: [
        {
          key: "unit",
          label: "Unit",
          type: "select",
          default: "auto",
          options: [{ value: "auto", label: "Auto" }],
        },
        { key: "showHumidity", label: "Humidity", type: "boolean", default: true },
        { key: "fontSize", label: "Size", type: "range", min: 36, max: 80, step: 2, default: 68 },
        { key: "textColor", label: "Color", type: "color", default: "#FFFFFF" },
        { key: "title", label: "Title", type: "string", default: "", maxLength: 24 },
      ],
    },
  ],
}
test("settings defaults and extension slots follow the SDK contract", () => {
  assert.deepEqual(validateSettings(weather), {
    unit: "auto",
    showHumidity: true,
    fontSize: 68,
    textColor: "#FFFFFF",
    title: "",
  })
  assert.ok(slotSpec("dock.item@1").permissions.includes("media.control"))
  assert.deepEqual(slotSpec("island.notification@1").permissions, [])
  assert.equal(slotSpec("dock.theme@1").kind, "theme")
  assert.equal(slotSpec("island.expanded@3"), undefined)
})
test("malformed fields and reserved keys rejected before packaging", () => {
  for (const change of [
    (f) => f.push(f[1]),
    (f) => (f[0].key = "constructor"),
    (f) => (f[0].key = "prototype"),
    (f) => (f[0].default = "not-an-option"),
    (f) => (f[1].default = "true"),
    (f) => (f[2].default = 37),
    (f) => (f[2].step = 0),
    (f) => (f[2].min = 99),
    (f) => (f[3].default = "#ff0"),
    (f) => (f[4].default = "x".repeat(25)),
    (f) => (f[4].other = true),
  ]) {
    const schema = structuredClone(weather)
    change(schema.groups[0].fields)
    assert.throws(() => validateSettings(schema))
  }
})
test("theme and settings are covered by package integrity", () => {
  for (const pack of [
    {
      manifest: { kind: "widget" },
      settings: structuredClone(weather),
      source: "",
      script: "",
      license: "",
      size: [100, 100],
    },
    { manifest: { kind: "theme" }, theme: { opacity: 50 }, license: "" },
  ]) {
    pack.integrity = integrity(pack)
    verifyIntegrity(pack)
    if (pack.theme) pack.theme.opacity = 25
    else pack.settings.groups[0].fields[0].default = "f"
    assert.throws(() => verifyIntegrity(pack))
  }
})
