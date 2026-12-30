import { PNG } from "pngjs"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve, basename } from "node:path"
const [, , source, sizeText, output = "assets/sprites"] = process.argv
if (!source || !/^\d+x\d+$/.test(sizeText ?? ""))
  throw Error("Usage: split-sprites.mjs image.png 64x64 output-directory")
const png = PNG.sync.read(readFileSync(resolve(source))),
  [fw, fh] = sizeText.split("x").map(Number)
if (fw < 1 || fh < 1 || png.width % fw || png.height % fh)
  throw Error("Sprite sheet dimensions must divide evenly by the frame size")
const count = (png.width / fw) * (png.height / fh)
if (count > 8) throw Error("A sprite sheet may contain at most 8 frames")
const dir = resolve(output)
mkdirSync(dir, { recursive: true })
let i = 0
for (let y = 0; y < png.height; y += fh)
  for (let x = 0; x < png.width; x += fw) {
    const frame = new PNG({ width: fw, height: fh })
    for (let row = 0; row < fh; row++) {
      const start = ((y + row) * png.width + x) * 4
      png.data.copy(frame.data, row * fw * 4, start, start + fw * 4)
    }
    writeFileSync(resolve(dir, `frame-${String(i++).padStart(3, "0")}.png`), PNG.sync.write(frame))
  }
let parent = dir
while (dirname(parent) !== parent && basename(parent) !== "assets") parent = dirname(parent)
const manifest =
  basename(parent) === "assets"
    ? resolve(dirname(parent), basename(dir) + "-frames.json")
    : dir + ".json"
writeFileSync(
  manifest,
  JSON.stringify(
    {
      width: fw,
      height: fh,
      frames: Array.from({ length: count }, (_, i) => `frame-${String(i).padStart(3, "0")}.png`),
    },
    null,
    2,
  ),
)
console.log(`Split ${count} frames into ${dir}`)
