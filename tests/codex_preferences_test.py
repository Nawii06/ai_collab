"""python -I -B tests/codex_preferences_test.py (합성 프로필만 사용한다)."""

from contextlib import redirect_stderr, redirect_stdout
import importlib.util
import io
import json
from pathlib import Path
import stat
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4


ROOT = Path(__file__).absolute().parents[1]
SPEC = importlib.util.spec_from_file_location("preferences", ROOT / "scripts" / "codex_preferences.py")
preferences = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(preferences)


class WindowsHomeTests(unittest.TestCase):
    def test_current_profile_from_windows_only(self):
        def fake_query(owner, folder, token, flags, buffer):
            self.assertEqual((owner, folder, token, flags), (None, 0x28, None, 0))
            buffer.value = r"C:\Users\Synthetic"
            return 0

        dll = SimpleNamespace(SHGetFolderPathW=fake_query)
        with patch.object(preferences.ctypes, "WinDLL", return_value=dll, create=True) as load, \
                patch.object(Path, "home") as from_env:
            if preferences.os.name == "nt":
                self.assertEqual(preferences._home(), Path(r"C:\Users\Synthetic"))
                load.assert_called_once_with("shell32.dll", winmode=0x00000800)
            else:
                with self.assertRaises(ValueError):
                    preferences._home()
                load.assert_not_called()
            from_env.assert_not_called()


class PreferencesTests(unittest.TestCase):
    def setUp(self):
        # Windows 샌드박스에서 작업 폴더의 권한을 상속한다. 합성 파일만 만들고 직접 회수한다.
        self.home = ROOT / ("codex-preferences-test-" + uuid4().hex)
        self.home.mkdir()
        self.addCleanup(self.home.rmdir)
        self.base = self.home / ".codex"
        self.base.mkdir()
        self.addCleanup(self.base.rmdir)
        self.config = self.base / "config.toml"
        self.default = self.base / "AGENTS.md"
        self.override = self.base / "AGENTS.override.md"
        for target in (self.config, self.default, self.override, self.base / "unrelated.txt", self.home / "synthetic.txt"):
            self.addCleanup(target.unlink, missing_ok=True)
        self.home_lookup = self.enterContext(patch.object(preferences, "_home", return_value=self.home))

    def invoke(self, *args, fail=False):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(sys, "argv", ["codex_preferences.py", *args]), redirect_stdout(out), redirect_stderr(err):
            result = preferences.main()
        self.assertEqual(err.getvalue(), "")
        self.assertEqual(result, 1 if fail else 0)
        text = out.getvalue()
        if fail:
            self.assertEqual(text, "")
            return
        self.assertTrue(text.isascii())
        self.assertNotIn("synthetic-private", text)
        data = json.loads(text)
        self.assertEqual(list(data), ["model", "effort", "rules"])
        return data

    def test_only_top_level_and_fixed_rule_order(self):
        self.config.write_text(
            'model = "gpt-5.12-codex-mini"\nmodel_reasoning_effort = "xhigh"\n'
            '[profiles.example]\nmodel = "synthetic-private"\nmodel_reasoning_effort = "hidden"\n',
            encoding="utf-8-sig",
        )
        self.default.write_bytes(
            "- 계산 결과를 다시 검산한다.\r\n- 한국어로 답변한다.\r\n"
            "synthetic-private\r\n- 제공된 근거만 사용한다.\r\n- 한국어로 답변한다.".encode("utf-8-sig")
        )
        self.assertEqual(self.invoke(), {
            "model": "gpt-5.12-codex-mini", "effort": "xhigh", "rules": ["ko", "evidence", "verify"],
        })

    def test_no_substring_or_whitespace_matching(self):
        self.default.write_bytes(
            " - 한국어로 답변한다.\n- 제공된 근거만 사용한다. \n- 계산 결과를 다시 검산한다. 첨부".encode()
        )
        self.assertEqual(self.invoke()["rules"], [])

    def test_override_skips_other_file_unless_blank(self):
        self.override.write_bytes("- 제공된 근거만 사용한다.".encode())
        self.default.write_bytes(b"\xff")
        self.assertEqual(self.invoke()["rules"], ["evidence"])
        self.override.write_bytes(b"synthetic-private")
        self.assertEqual(self.invoke()["rules"], [])
        self.override.write_bytes(b" \r\n\t")
        self.default.write_bytes("- 한국어로 답변한다.".encode())
        self.assertEqual(self.invoke()["rules"], ["ko"])

    def test_missing_values_and_unrelated_files(self):
        (self.base / "unrelated.txt").write_bytes(b"\xff")
        expected = {"model": None, "effort": None, "rules": []}
        self.assertEqual(self.invoke(), expected)
        self.config.write_bytes(b'[settings]\nmodel = "synthetic-private"')
        self.assertEqual(self.invoke(), expected)

    def test_argument_rejected_before_lookup(self):
        self.invoke("synthetic-private", fail=True)
        self.home_lookup.assert_not_called()

    def test_bad_values_or_toml_fail_without_output(self):
        for raw in [
            'model = "synthetic-private"', 'model = "gpt-44"', 'model = "gpt-5.123"',
            'model = "gpt-5-codex-pro-mini-low-preview"', 'model = "gpt-5\\n"',
            'model = "gpt-5-notallowed"', 'model = ["gpt-5"]', 'model = false',
            'model_reasoning_effort = "unknown"', 'model_reasoning_effort = 4',
            'model_reasoning_effort = ["low"]', 'model="gpt-5"\nmodel="gpt-4"', 'invalid = "synthetic-private',
        ]:
            with self.subTest(raw=raw):
                self.config.write_bytes(raw.encode())
                self.invoke(fail=True)

    def test_invalid_utf8_and_file_size(self):
        self.default.write_bytes(b" " * (512 * 1024))
        self.assertEqual(self.invoke()["rules"], [])
        for path in (self.config, self.override, self.default):
            for data in (b"\xff", b" " * (512 * 1024 + 1)):
                path.write_bytes(data)
                self.invoke(fail=True)
                path.write_bytes(b"")

    def test_hardlink_rejected(self):
        source = self.home / "synthetic.txt"
        source.write_bytes(b'model = "gpt-5"')
        self.config.hardlink_to(source)
        self.invoke(fail=True)

    def test_links_rejected_before_read_without_symlink_privileges(self):
        original = Path.lstat
        for target, kind, attributes in [
            (self.config, stat.S_IFLNK, 0),
            (self.config, stat.S_IFREG, stat.FILE_ATTRIBUTE_REPARSE_POINT),
            (self.base, stat.S_IFDIR, stat.FILE_ATTRIBUTE_REPARSE_POINT),
            (self.home, stat.S_IFLNK, 0),
        ]:
            def metadata(path):
                if path == target:
                    return SimpleNamespace(st_mode=kind, st_file_attributes=attributes, st_nlink=1, st_size=0)
                return original(path)

            with patch.object(Path, "lstat", metadata), patch.object(Path, "open") as opened:
                self.invoke(fail=True)
                opened.assert_not_called()

    def test_path_swap_is_rejected(self):
        self.config.write_bytes(b'model = "gpt-5"')
        other = self.home / "synthetic.txt"
        other.write_bytes(b'model = "gpt-4"')
        with patch.object(preferences.os, "fstat", return_value=other.stat()):
            self.invoke(fail=True)


if __name__ == "__main__":
    unittest.main()
