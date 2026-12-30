import { existsSync, lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import contract from "../schema/contract.json" with { type: "json" }

// Project authors choose a kind and a slot. Only serialized packages need a protocol version.
export function packageManifest(source) {
  const manifest = { apiVersion: contract.apiVersion, ...source }
  if (manifest.apiVersion !== contract.apiVersion)
    throw Error("Unsupported plugin apiVersion. Expected " + contract.apiVersion)
  return manifest
}

export const slotSpec = (id) => contract.slots.find((s) => s.id + "@" + s.version === id)
const text = (value) =>
  typeof value === "string" && value.length > 0 && value.length <= 96 && !/[\x00-\x1f]/.test(value)
const exact = (o, keys) =>
  o &&
  typeof o === "object" &&
  !Array.isArray(o) &&
  Object.keys(o).length === keys.length &&
  keys.every((k) => Object.hasOwn(o, k))
function check(ok, key = "schema") {
  if (!ok) throw Error("Invalid settings.json: " + key)
}

export function validateSettings(schema) {
  check(
    exact(schema, ["version", "groups"]) &&
      schema.version === 1 &&
      Buffer.byteLength(JSON.stringify(schema)) <= 32768,
  )
  check(Array.isArray(schema.groups) && schema.groups.length && schema.groups.length <= 8)
  const defaults = {}
  for (const group of schema.groups) {
    check(
      exact(group, ["title", "fields"]) &&
        text(group.title) &&
        Array.isArray(group.fields) &&
        group.fields.length,
    )
    for (const field of group.fields) {
      const { key, type, label, default: v } = field
      check(
        typeof key === "string" &&
          /^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(key) &&
          key !== "prototype" &&
          !(key in defaults) &&
          text(label),
        key,
      )
      const keys = ["key", "type", "label", "default"]
      switch (type) {
        case "boolean":
          check(typeof v === "boolean", key)
          break
        case "color":
          check(typeof v === "string" && /^#[A-Fa-f0-9]{6}$/.test(v), key)
          break
        case "string":
          keys.push("maxLength")
          check(
            Number.isInteger(field.maxLength) &&
              field.maxLength > 0 &&
              field.maxLength <= 256 &&
              typeof v === "string" &&
              v.length <= field.maxLength,
            key,
          )
          break
        case "number":
        case "range": {
          keys.push("min", "max", "step")
          const { min, max, step } = field
          check(
            [min, max, step, v].every((n) => Number.isInteger(n) && Math.abs(n) <= 1000000) &&
              min <= v &&
              v <= max &&
              step > 0 &&
              (v - min) % step === 0,
            key,
          )
          break
        }
        case "select":
        case "radio": {
          keys.push("options")
          const choices = new Set()
          check(Array.isArray(field.options) && field.options.length <= 32, key)
          for (const o of field.options) {
            check(
              exact(o, ["value", "label"]) &&
                text(o.label) &&
                text(o.value) &&
                !choices.has(o.value),
              key,
            )
            choices.add(o.value)
          }
          check(choices.has(v), key)
          break
        }
        default:
          check(false, key)
      }
      check(exact(field, keys), key)
      defaults[key] = v
    }
  }
  check(Object.keys(defaults).length <= 64)
  return defaults
}

export function settingsTypes(declaration, schema) {
  if (!schema) return declaration
  const properties = schema.groups
    .flatMap((g) => g.fields)
    .map((f) => {
      const type = f.options
        ? f.options.map((o) => JSON.stringify(o.value)).join(" | ")
        : typeof f.default
      return "    readonly " + f.key + ": " + type
    })
  return declaration.replace(
    "Readonly<Record<string,string | boolean | number>>",
    () => "{\n" + properties.join("\n") + "\n  }",
  )
}

export function settingsFor(dir) {
  const path = join(dir, "settings.json")
  if (!existsSync(path)) return
  const file = lstatSync(path)
  check(file.isFile() && file.size <= 32768)
  const schema = JSON.parse(readFileSync(path, "utf8"))
  validateSettings(schema)
  return schema
}
