// 普通三段式整数命令的唯一范围表。快捷键、布局码等仍使用专用校验器。
// 修改后运行 node native-rebuild/tools/generate-page-ranges.mjs 并提交生成的 C++ 表。
export const pageRanges = {
  dock: {
    screen: [0, 64],
    iconScale: [50, 120],
    position: [0, 100],
    positionOffset: [0, 50],
    bottomOffset: [0, 160],
    iconSpacing: [4, 24],
    animationDuration: [50, 2000],
    launchpadScale: [60, 140],
    launchpadIconScale: [50, 120],
    reflectionRatio: [0, 100],
    reflectionTransparency: [0, 100],
  },
  clock: {
    scale: [40, 300],
    instance: [1, 16],
  },
  weather: {
    scale: [50, 300],
    instance: [1, 16],
  },
  almanac: {
    scale: [50, 300],
    instance: [1, 16],
  },
  performance: {
    renderer: [0, 16],
    scale: [50, 300],
    instance: [1, 16],
  },
  widget: {
    add: [1, 16],
    rollback: [1, 16],
    uninstall: [1, 16],
    revoke: [1, 160],
    grant: [1, 160],
  },
  todayTodo: {
    scale: [50, 300],
    instance: [1, 32],
  },
  calendar: {
    scale: [50, 300],
    instance: [1, 16],
  },
  moments: {
    scale: [50, 300],
    instance: [1, 16],
  },
  pomodoro: {
    scale: [50, 300],
    instance: [1, 16],
  },
  countdown: {
    scale: [50, 300],
    instance: [1, 16],
  },
  spectrum: {
    instance: [1, 16],
  },
  organizer: {
    instance: [1, 64],
  },
};

export function validPageInteger(kind, action, value) {
  if (!Number.isSafeInteger(value) || typeof kind !== 'string' || typeof action !== 'string' ||
      !Object.hasOwn(pageRanges, kind) || !Object.hasOwn(pageRanges[kind], action)) return false;
  const [min, max] = pageRanges[kind][action];
  return value >= min && value <= max;
}
