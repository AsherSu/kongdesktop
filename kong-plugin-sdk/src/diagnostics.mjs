export function diagnostic(error) {
  const message = String(error?.message ?? error)
  const ts = message.match(/([^\r\n]+\.tsx?)\((\d+),(\d+)\): error (TS\d+)/)
  const local = message.match(/([^\r\n]+\.tsx?):(\d+)\s/)
  const build = error?.errors?.[0]
  let code =
    error?.code ??
    (ts
      ? "TYPE_ERROR"
      : /permission/i.test(message)
        ? "PERMISSION_REQUIRED"
        : /preflight|host failed|preview failed/i.test(message)
          ? "RUNTIME_FAILED"
          : /integrity|digest/i.test(message)
            ? "INTEGRITY_MISMATCH"
            : "INVALID_ARGUMENT")
  const suggestions = {
    ENOENT: "检查输入路径以及本地原生工具是否已构建。",
    TYPE_ERROR: "按照源码位置修正类型，运行 check 再验证。",
    PERMISSION_REQUIRED: "运行 permissions 查看建议，在清单中声明权限后重新打包。",
    RUNTIME_FAILED: "运行 check --json，检查宿主与 SDK 能力是否匹配。",
    INTEGRITY_MISMATCH: "从原项目重新打包，避免直接修改包内内容。",
    INVALID_ARGUMENT: "检查命令参数、清单和资源预算。",
  }
  return {
    code,
    message,
    source: ts
      ? { file: ts[1], line: Number(ts[2]), column: Number(ts[3]), code: ts[4] }
      : build?.location
        ? {
            file: build.location.file,
            line: build.location.line,
            column: build.location.column + 1,
          }
        : local
          ? { file: local[1], line: Number(local[2]) }
          : undefined,
    suggestion: suggestions[code] ?? "检查错误消息后重新执行。",
  }
}
