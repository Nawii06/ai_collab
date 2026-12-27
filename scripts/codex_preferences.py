"""Codex 개발 프로필에서 허용한 표현 설정과 고정 규칙의 식별자만 반환한다."""

import ctypes
import json
import os
from pathlib import Path
import re
import stat
import sys

if sys.version_info < (3, 11):
    raise SystemExit(1)

import tomllib


LIMIT = 512 * 1024
MODEL = re.compile(
    r"gpt-[0-9](?:\.[0-9]{1,2})?"
    r"(?:-(?:codex|pro|mini|plus|max|astra|sol|high|xhigh|latest|fast|medium|low|spark|thinking|chat|preview)){0,4}"
)
EFFORTS = ("none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra")
RULES = (
    ("- 한국어로 답변한다.", "ko"),
    ("- 제공된 근거만 사용한다.", "evidence"),
    ("- 계산 결과를 다시 검산한다.", "verify"),
)


def _home() -> Path:
    if os.name != "nt":
        raise ValueError
    # 환경 변수에 지정한 임의 프로필을 따르지 않는다. 시스템 DLL로 CSIDL_PROFILE을 조회한다.
    query = ctypes.WinDLL("shell32.dll", winmode=0x00000800).SHGetFolderPathW
    query.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32,
                      ctypes.POINTER(ctypes.c_wchar)]
    query.restype = ctypes.c_long
    buffer = ctypes.create_unicode_buffer(260)
    if query(None, 0x28, None, 0, buffer) != 0:
        raise ValueError
    home = Path(buffer.value)
    if (not home.is_absolute() or not re.fullmatch("[A-Za-z]:", home.drive)
            or len(home.parts) < 2 or ".." in home.parts):
        raise ValueError
    return home


def _check(entry: os.stat_result, *, directory: bool = False) -> None:
    if stat.S_ISLNK(entry.st_mode) or (
        getattr(entry, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    ):
        raise ValueError
    if directory:
        if not stat.S_ISDIR(entry.st_mode):
            raise ValueError
    elif not stat.S_ISREG(entry.st_mode) or entry.st_nlink != 1 or entry.st_size > LIMIT:
        raise ValueError


def _read(path: Path) -> str:
    try:
        original = path.lstat()
    except FileNotFoundError:
        return ""
    _check(original)
    with path.open("rb") as stream:
        # 열기 전후에 같은 일반 파일이며 링크가 없는지 확인한 뒤 내용에 접근한다.
        opened = os.fstat(stream.fileno())
        _check(opened)
        if not os.path.samestat(original, opened):
            raise ValueError
        data = stream.read(LIMIT + 1)
        current = path.lstat()
        _check(current)
        if (not os.path.samestat(opened, current) or len(data) > LIMIT
                or len(data) != original.st_size or current.st_mtime_ns != original.st_mtime_ns):
            raise ValueError
    return data.decode("utf-8-sig", errors="strict")


def _preferences() -> dict:
    base = _home() / ".codex"
    for directory in (*reversed(base.parents), base):
        _check(directory.lstat(), directory=True)

    config = tomllib.loads(_read(base / "config.toml"))
    model = config.get("model")
    effort = config.get("model_reasoning_effort")
    if model is not None and (not isinstance(model, str) or not MODEL.fullmatch(model)):
        raise ValueError
    if effort is not None and effort not in EFFORTS:
        raise ValueError

    instructions = _read(base / "AGENTS.override.md")
    if not instructions.strip():
        instructions = _read(base / "AGENTS.md")
    lines = set(re.split(r"\r\n?|\n", instructions))
    return {"model": model, "effort": effort, "rules": [key for line, key in RULES if line in lines]}


def main() -> int:
    if len(sys.argv) != 1:
        return 1
    try:
        payload = json.dumps(_preferences(), ensure_ascii=True, separators=(",", ":"))
        sys.stdout.write(payload)
        return 0
    except (Exception, KeyboardInterrupt):
        # TOML 오류 메시지에도 경로나 설정 원문이 들어갈 수 있다.
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
