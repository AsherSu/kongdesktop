// Plain data only. Missing tokens leave platform defaults intact.
export function validateTheme(theme) {
  if (!theme || typeof theme !== "object" || Array.isArray(theme))
    throw Error("Expected a theme object")
  for (const [key, value] of Object.entries(theme)) {
    const valid =
      key === "radius"
        ? Number.isInteger(value) && value >= 0 && value <= 64
        : key === "fontScale"
          ? Number.isFinite(value) && value >= 0.75 && value <= 2
          : key === "material"
            ? ["glass", "none"].includes(value)
            : ["background", "foreground", "accent"].includes(key) &&
              typeof value === "string" &&
              /^#[0-9a-f]{6}$/i.test(value)
    if (!valid) throw Error("Invalid theme token " + key)
  }
  return Object.freeze({ ...theme })
}
