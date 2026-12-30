import { createHash } from "node:crypto"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, isAbsolute, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const sdk = dirname(dirname(fileURLToPath(import.meta.url)))
const root = realpathSync(
  join(sdk, existsSync(join(sdk, "kong-skills")) ? "." : "..", "kong-skills"),
)
const sources = JSON.parse(readFileSync(join(root, "third-party/design.lock.json"), "utf8"))
const catalog = new Map()
const knownNames = new Set()
for (const { repository, revision, category, distribution, skills, archive } of sources) {
  for (const skill of skills) {
    const id = `${repository}/${skill.path}`
    knownNames.add(skill.name.toLowerCase())
    knownNames.add(id.toLowerCase())
    const path = `third-party/${skill.existing ?? `${distribution}/${id}`}`
    if (distribution === "local" && !existsSync(join(root, path))) continue
    catalog.set(id, {
      id,
      name: skill.name,
      category,
      repository,
      revision,
      archive,
      path,
      sha256: skill.sha256,
      distribution,
    })
  }
}

// Ordered Kong preferences. Upstream identifiers stay intact in the lock file.
const directions = [
  [/工业|点阵|nothing/i, "nothing-design", "industrial-brutalist-ui"],
  [/极简|minimalist/i, "minimalist-ui"],
  [/玻璃|毛玻璃|glass/i, "glassmorphism"],
  [/复古|怀旧/, "retro", "vintage"],
  [/霓虹|赛博/, "neon"],
  [/高端|精致|柔和/, "high-end-visual-design"],
  [/苹果|apple|macos/i, "apple-design"],
  [/像素|pixel art/i, "pixelcore", "pixelfx"],
  [/折纸|纸雕|剪纸/, "papercraft"],
  [/手绘|线稿/, "handdraw-style-prompter", "hand-drawn"],
  [
    /小游戏|单键游戏|mini[ -]?games?/i,
    "designing-mini-games",
    "designing-minimal-game-rules",
    "prototype-fast",
    "game-loop",
  ],
  [/游戏|精灵图|game art/i, "create-game-assets", "game-ui-workflow", "sprite-gen"],
  [/三维|立体|3d/i, "3dviz-pro-max", "blender-core"],
  [/等距|机械/, "anatomy"],
  [/图标|icon/i, "icon-design", "kubai-icons"],
  [/标志|商标|logo/i, "logo-design"],
  [/海报|插画|画布/, "canvas-design", "gc-minimal-zine-poster-v0-3"],
  [/幻灯片|演示文稿|ppt/i, "frontend-slides"],
  [/动画|动效|缓动|motion|animation/i, "motion-design", "emil-design-eng"],
  [/悬停|手势|拖动|hover/i, "gestures", "emil-design-eng"],
  [/仪表盘|监控|数据卡|dashboard/i, "dashboard-design", "interface-design"],
  [/改版|美化|审查|精修|去\s*ai|ai\s*味|redesign|audit/i, "impeccable", "unslop"],
  [/配色|色板|颜色/, "better-colors", "ui-ux-pro-max"],
  [/字体|排版/, "better-typography", "better-layout"],
  [/方案|风格|画风|美术方向/, "design-taste-frontend", "hallmark", "oil-ui"],
  [/桌面|布局|组件|卡片|应用|widget/i, "interface-design", "better-layout"],
]

export function searchSkills(query = "") {
  const q = query.trim().toLowerCase()
  const exact = knownNames.has(q)
  const preferred = directions
    .filter(([pattern]) => pattern.test(q))
    .flatMap(([, ...names]) => names)
  const results = []
  for (const { id, name, category, distribution, repository } of catalog.values()) {
    const index = preferred.indexOf(name)
    const score = !q
      ? 1
      : name.toLowerCase() === q || id.toLowerCase() === q
        ? 1000
        : exact
          ? 0
          : index >= 0
            ? 500 - index
            : id.toLowerCase().includes(q) || category.includes(q)
              ? 1
              : 0
    if (score) results.push({ score, id, name, category, distribution, repository })
  }
  results.sort((a, b) => b.score - a.score)
  return results.map(({ score, ...item }) => item)
}

export function readSkill(id) {
  const skill = catalog.get(id)
  if (!skill) throw Error("Unknown skill id. Choose an id returned by skills.")
  const file = realpathSync(join(root, skill.path))
  const rel = relative(root, file)
  if (isAbsolute(rel) || rel.startsWith("..")) throw Error("Skill outside kong-skills")
  const bytes = readFileSync(file)
  if (createHash("sha256").update(bytes).digest("hex") !== skill.sha256)
    throw Error(`Skill differs from the pinned source: ${id}`)
  return { ...skill, path: `kong-skills/${skill.path}`, text: bytes.toString("utf8") }
}
