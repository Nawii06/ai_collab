import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedName, FileBoundaryError, FileVault, fileLimit } from "../src/tools/files.ts";

test("T05-A · D11 | 등록된 자료의 직접 자식 Markdown·CSV 이름만 허용한다", () => {
  for (const good of ["합성 예산 A.md", "예산 B (검산).csv", "result-1.v2.CSV", "test_2.MD"]) {
    assert.equal(allowedName(good), true);
  }
  for (const value of [
    "", ".", "..", null, 1, {}, "..\\기밀.csv", "../tmp/예산.md", "다른\\예산.md", "C:\\test.csv",
    "C:예산.md", "\\\\서버\\공유\\결과.md", "\\\\?\\C:\\예산.md", "\\\\.\\예산.md", "\\예산.md",
    "CON.csv", "com1.md", "lpt0.CSV", "COM¹.csv", "nul .csv", "NUL.abc.csv", "PRN.MD", "aux.txt.csv",
    "x.md:대체.csv", "x.csv::$DATA", "목록~1.md", "예산..csv", ".md", "예산.csv.", "예산.csv ",
    " 예산.md", "a?.csv", "a*.csv", "보호\u202E.md", "제어\n.csv", "제어.csv\n", "a\0.md", "가.csv",
    "01.xlsx", "02.HWP", "03.hwpx", "04.html", "05.bat", "한".repeat(118) + ".md",
  ]) assert.equal(allowedName(value), false);
  assert.equal(fileLimit, 1024 * 1024);
});

test("T05-A · D11 | 입력·출력 루트 중복, 중첩, 불명확한 네임스페이스는 접근 전에 거부한다", () => {
  const root = "C:\\가상\\입력";
  for (const target of [
    root.toLowerCase(), root + "\\하위", "C:\\가상", "D:상대", "share", "D:\\WORK\\..\\WORK",
    "\\\\서버\\공유", "\\\\?\\C:\\가상", "\\\\.\\C:\\가상", "C:\\", "D:\\ADS:경로", "C:\\별칭~1",
  ]) {
    assert.throws(() => new FileVault(root, target), e => e instanceof FileBoundaryError &&
      e.code === "blocked" && !e.message.includes(target));
  }
});
