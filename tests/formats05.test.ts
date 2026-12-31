import assert from "node:assert/strict";
import { test } from "node:test";
import { csvCell, renderCopy } from "../src/tools/formats.ts";

// 생성기와 별개로 필드 경계를 복원한다. 인용 안의 CRLF는 새 레코드가 아니다.
function records(csv: string): string[][] {
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n)/y;
  const rows: string[][] = [];
  let row: string[] = [];
  while (field.lastIndex < csv.length) {
    const match = field.exec(csv);
    assert.ok(match);
    row.push(match[1]?.replaceAll('""', '"') ?? match[2]!);
    if (match[3] === "\r\n") {
      rows.push(row);
      row = [];
    }
  }
  assert.deepEqual(row, []);
  return rows;
}

function utf8(text: string) {
  const bytes = Buffer.from(text, "utf8");
  const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  assert.equal(decoded, text);
  return decoded;
}

for (const mode of ["mock", "handoff"] as const) {
  test(`T05-A · D12 | ${mode} 합성 예산 A·B의 Markdown·CSV는 같은 정수 검산과 출처·미확인 범위를 보존한다`, () => {
    for (const [subject, label, values, calculation] of [
      ["budget", "합성 예산 A", [10, 1, 2_000_000, 9, 18_000_000, 2_000_000], "9명 × 2,000,000원 = 18,000,000원"],
      ["budgetB", "합성 예산 B", [7, 2, 300_000, 5, 1_500_000, 600_000], "5명 × 300,000원 = 1,500,000원"],
    ] as const) {
      const md = utf8(renderCopy(subject, "md", mode, true));
      const csv = utf8(renderCopy(subject, "csv", mode, true));
      assert.ok(md.startsWith("# " + label));
      assert.ok(md.includes(calculation));
      assert.ok(csv.includes("," + values.join(",") + ","));
      const rows = records(csv);
      assert.equal(rows.length, 2);
      const [header, row] = rows;
      assert.ok(header && row);
      assert.equal(row.length, header.length);
      assert.equal(header[5], "지급 예정액(원)");
      assert.equal(row[0], label);
      assert.deepEqual(row.slice(1, 7), values.map(String));
      assert.equal(row[7], `신청 ${values[0]}명 중 취소 ${values[1]}명 제외\r\n${calculation}`);
      assert.match(row[11]!, /"텍스트 · "/);
      for (const output of [md, csv]) {
        assert.match(output, mode === "mock" ? /모의 자동 협업/ : /사용자 인계.*반입 출처 미검증/);
        assert.match(output, /두 검토 결과 일치/);
        assert.match(output, /과금 미확인.*지급·발송 없음/);
      }
      for (const format of ["md", "csv"] as const) {
        const selected = renderCopy(subject, format, mode, false);
        assert.doesNotMatch(selected, /두 검토 결과 일치/);
        assert.match(selected, /미합의 · 사용자 선택/);
        assert.equal(renderCopy(subject, format, mode, true), format === "md" ? md : csv);
      }
    }
  });
}

test("T05-A · D12 | 셀 경계와 문자열을 보존하고 공백·탭·개행·무폭 문자 및 전각 수식 기호를 처리한다", () => {
  const note = '첫 줄, "인용"\r\n둘째 줄, "끝"';
  const safe = ["", "보통 문장", note, "한글 😀", "1+1", "A@B"];
  const risk = ["=1+1", "\t+2", "  \r\n-10", "\n@가", "\t\u200b =1", "\u00a0＋2", "﹣3", "＠가",
    " ＝9", "\ufeff-1", "\u2060−1", "\r\n   =1,\"두 줄\"\n=3"];
  const line = [...safe, ...risk].map(csvCell).join(",") + "\r\n";
  assert.deepEqual(records(utf8(line)), [[...safe, ...risk.map(value => "텍스트 · " + value)]]);
  assert.equal(csvCell(18_000_000), "18000000");
});

test("T05-A · D12 | 비정수·손상 문자열·다른 형식·실제 모드를 거부하고 오류에 입력을 넣지 않는다", () => {
  for (const value of [-1, NaN, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1, "\u0000=1", "\u001f=1",
    "\u0085@1", "차단표식\ud800", "\udfff"]) {
    assert.throws(() => csvCell(value), { message: "CSV에 안전하게 기록할 수 없는 값입니다." });
  }
  for (const args of [
    ["notice", "csv", "handoff", true], ["budget", "xlsx", "mock", true],
    ["budget", "hwp", "mock", true], ["budget", "md", "live", true],
    ["budget", "md", "mock", "차단표식"],
  ]) {
    assert.throws(() => renderCopy(...args as Parameters<typeof renderCopy>),
      { message: "합성 예산과 사본 형식을 확인하세요." });
  }
});
