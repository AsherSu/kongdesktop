"""Regression tests for the standalone SDK archive."""
import contextlib
import importlib.util
import io
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile


SPEC = importlib.util.spec_from_file_location(
    "build_sdk_package", Path(__file__).with_name("build-sdk-package.py"))
PACKAGE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(PACKAGE)


class SdkPackageTests(unittest.TestCase):
    def test_archive_includes_distributable_skills_tree(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            binaries = root / "bin"
            binaries.mkdir()
            for name in PACKAGE.TOOLS:
                (binaries / name).write_bytes(name.encode("ascii"))
            with patch.object(sys, "argv", [
                    str(SPEC.origin), "--host", str(binaries / PACKAGE.HOST), "--out-dir", str(root)]):
                with contextlib.redirect_stdout(io.StringIO()):
                    PACKAGE.main()

            with ZipFile(root / f"{PACKAGE.NAME}.zip") as archive:
                self.assertIsNone(archive.testzip())
                for path in ("src/index.js", "src/compile.mjs", "GUIDE.md", "examples/pulse/widget.tsx"):
                    self.assertIn(f"{PACKAGE.NAME}/{path}", archive.namelist())
                for path in ("sdk.js", "widget.d.ts", "V2.md"):
                    self.assertNotIn(f"{PACKAGE.NAME}/{path}", archive.namelist())
                skills = PACKAGE.ROOT / "kong-skills"
                expected = {
                    f"{PACKAGE.NAME}/{path.relative_to(PACKAGE.ROOT).as_posix()}": path
                    for path in skills.rglob("*")
                    if not path.is_relative_to(skills / "third-party/local") and path.is_file()
                }
                actual = {
                    name for name in archive.namelist()
                    if name.startswith(f"{PACKAGE.NAME}/kong-skills/")
                }
                self.assertIn(f"{PACKAGE.NAME}/kong-skills/kong-design-router/SKILL.md", actual)
                self.assertEqual(actual, set(expected))
                for name, path in expected.items():
                    self.assertEqual(archive.read(name), path.read_bytes(), name)
                self.assertEqual(
                    archive.read(f"{PACKAGE.NAME}/kong-widget/SKILL.md"),
                    (skills / "kong-widget/SKILL.md").read_bytes())
                for name in PACKAGE.TOOLS:
                    self.assertEqual(
                        archive.read(f"{PACKAGE.NAME}/{name}"),
                        (binaries / name).read_bytes())


if __name__ == "__main__":
    unittest.main()
