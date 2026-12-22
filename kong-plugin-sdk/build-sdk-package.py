"""Package the standalone Windows x64 widget SDK and its native tools."""
import argparse
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

SDK = Path(__file__).resolve().parent
ROOT = SDK.parent
NAME = "KongdesktopWidgetSDK-1.0.0"
HOST = "KongPluginHost.exe"
TOOLS = (HOST, "KongGpuCompiler.exe", "KongPluginPreview.exe", "KongPluginBenchmark.exe")
DEFAULT_BIN = ROOT / "build-artifacts/native-rebuild/release"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", type=Path, help="KongPluginHost.exe alongside Preview and Benchmark",
                        default=Path(os.environ.get("KONG_WIDGET_BIN") or DEFAULT_BIN) / HOST)
    parser.add_argument("--out-dir",type=Path,help="Optional output folder for local builds")
    args = parser.parse_args()
    host = args.host
    if host.name.lower() != HOST.lower():
        parser.error(f"--host must point to {HOST}")
    for name in TOOLS:
        if not (host.parent / name).is_file():
            parser.error(f"Missing {host.parent / name}. Build the kongdesktop-widget-sdk target.")

    dist = args.out_dir or ROOT / "dist"
    dist.mkdir(exist_ok=True)
    output = dist / f"{NAME}.zip"
    # Publish only after every input has been read and the archive has been verified.
    with TemporaryDirectory(dir=dist) as tmp:
        package = Path(tmp) / output.name
        with ZipFile(package, "w", ZIP_DEFLATED, compresslevel=7) as archive:
            for name in ("cli.mjs", "mcp.mjs", "sdk.js", "widget.d.ts", "V2.md",
                         "README.md", "README-SDK.md", "package.json", "package-lock.json",
                         "THIRD-PARTY-NOTICES.txt"):
                archive.write(SDK / name, f"{NAME}/{name}")
            for folder in ("schema", "v2", "vendor", "examples", "tools"):
                for path in sorted((SDK / folder).rglob("*")):
                    relative = path.relative_to(SDK)
                    if "node_modules" in relative.parts or path.name.endswith((".test.mjs", ".test.js")):
                        continue
                    if path.is_file():
                        archive.write(path, f"{NAME}/{relative.as_posix()}")
            for path in sorted((ROOT / "kong-skills").rglob("*")):
                if path.is_file():
                    archive.write(path, f"{NAME}/{path.relative_to(ROOT).as_posix()}")
            archive.write(ROOT / "kong-skills/kong-widget/SKILL.md", f"{NAME}/kong-widget/SKILL.md")
            archive.write(ROOT / "kong-render/THIRD-PARTY-NOTICES.txt",
                          f"{NAME}/KongPluginHost-THIRD-PARTY-NOTICES.txt")
            for name in TOOLS:
                archive.write(host.parent / name, f"{NAME}/{name}")
        with ZipFile(package) as archive:
            if archive.testzip():
                raise RuntimeError("SDK archive verification failed")
            for name in TOOLS:
                if archive.read(f"{NAME}/{name}") != (host.parent / name).read_bytes():
                    raise RuntimeError(f"SDK archive binary mismatch: {name}")
        package.replace(output)
    print(output, output.stat().st_size)


if __name__ == "__main__":
    main()
