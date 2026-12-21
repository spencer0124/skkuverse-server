import {
  MAX_DISPLAY_WIDTH,
  bannedWords,
  declarativeEnding,
  displayWidth,
  koreanViolations,
  leadingConnective,
} from "../helpers/architecture/adr-korean";
import { filesUnder, readSource } from "../helpers/architecture/tree";

const FILE = "docs/decisions/0042-sample-decision.md";

const GOOD = [
  "# 0042. 샘플 결정",
  "",
  "- 문제: 샘플 문제가 `버그다`",
  "- 결정: 샘플 결정",
  "",
  "| ID | 결정 |",
  "| --- | --- |",
  "| D1 | 첫째 카드 |",
  "",
  "## 결정",
  "",
  "### D1. 첫째 카드",
  "",
  "- 결정: 첫째 결정을 함",
  "  - 세부는 `isReady`",
  "- 근거: 2026-12-01, 샘플 수치 3개가 있음",
  "- 감수: 즉시 반영, 비용은 `Status` 열 하나",
  "",
].join("\n");

function swap(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`fixture lacks ${JSON.stringify(from)}`);
  return text.replace(from, to);
}

const lineNo = (text: string, needle: string) => text.split("\n").findIndex((l) => l.includes(needle)) + 1;
const found = (text: string) => koreanViolations(text, FILE).map((m) => m.replace(`${FILE}:`, "").replace(/\. Fix: [\s\S]*$/, ""));

describe("ADR Korean prose rules apply as specified", () => {
  it("passes conforming prose, code spans exempt", () => {
    expect(koreanViolations(GOOD, FILE)).toEqual([]);
  });

  it("names the file, the line and the fix in every message", () => {
    const text = swap(GOOD, "- 결정: 샘플 결정", "- 결정: 샘플 결정을 내린다");

    const violations = koreanViolations(text, FILE);

    expect(violations).toEqual([
      `${FILE}:${lineNo(text, "내린다")}: the line ends in the declarative ending "내린다". Fix: end the line in a noun or in ~함 or ~음, never ~한다, ~이다, ~했다 or ~합니다`,
    ]);
  });

  describe("a line ends in a noun or in ~함 or ~음", () => {
    it.each([
      "결정을 한다",
      "이 값은 상수이다",
      "상태가 바뀐다",
      "필드가 있다",
      "필드가 없다",
      "값을 저장했다",
      "처음에는 `x`였다",
      "요청을 처리합니다",
      "읽기 전용입니다",
      "그렇게 한다.",
      "그렇게 한다!",
      "(그것이 맞다)",
      '"저장한다"',
      "목록을 비운다 )",
      "- 결정: 값을 쓴다",
      "### D1. 값을 쓴다",
      "| D1 | 값을 쓴다",
    ])("fails %j", (line) => {
      expect(declarativeEnding(line)).toBeDefined();
    });

    it.each([
      "결정을 함",
      "값이 바뀜",
      "필드 없음",
      "처리 결과 저장",
      "다음",
      "다시 시도",
      "다만 값은 그대로",
      "마지막은 `한다`",
      "마지막은 `이다` 와 `했다`",
      "값을 쓴다 `x`",
      "값을 쓴다 (`LiveEtaDeps`)",
      "ends in done",
      "| D1 | 값을 쓴다 |",
      "",
    ])("passes %j", (line) => {
      expect(declarativeEnding(line)).toBeUndefined();
    });

    it("names the word the line ends in", () => {
      expect(declarativeEnding("값을 저장했다")).toBe("저장했다");
      expect(declarativeEnding("값을 저장했다.")).toBe("저장했다");
    });

    it("checks headings, head lines, bullets and sub-bullets, and skips fences, comments and frontmatter", () => {
      const text = [
        "---",
        "title: 쓴다",
        "---",
        "# 0042. 샘플을 만든다",
        "",
        "- 문제: 문제가 있다",
        "- 결정: 결정이다",
        "",
        "## 결정",
        "",
        "### D1. 첫째를 한다",
        "",
        "- 결정: 결정함",
        "  - 세부를 쓴다",
        "",
        "```",
        "코드를 쓴다",
        "```",
        "<!-- 주석을 쓴다 -->",
        "",
      ].join("\n");

      const violations = found(text);

      expect(violations).toEqual([
        '4: the line ends in the declarative ending "만든다"',
        '6: the line ends in the declarative ending "있다"',
        '7: the line ends in the declarative ending "결정이다"',
        '11: the line ends in the declarative ending "한다"',
        '14: the line ends in the declarative ending "쓴다"',
      ]);
    });
  });

  describe("a bullet does not start with a connective", () => {
    it.each(["그리고", "그래서", "하지만", "따라서", "또한", "그러나", "즉", "그런데"])("fails %s at the start of a bullet and a sub-bullet", (word) => {
      expect(leadingConnective(`- ${word} 값이 바뀜`)).toBe(word);
      expect(leadingConnective(`  - ${word} 값이 바뀜`)).toBe(word);
      expect(leadingConnective(`    * ${word}, 값이 바뀜`)).toBe(word);
    });

    it.each(["결정", "근거", "감수", "기각", "문제"])("fails a connective after the %s label", (label) => {
      expect(leadingConnective(`- ${label}: 따라서 값이 바뀜`)).toBe("따라서");
      expect(leadingConnective(`  - ${label}: 즉, 값이 바뀜`)).toBe("즉");
    });

    it.each([
      "- 즉시 반영",
      "- 즉각 응답",
      "- 따라서는 안 됨",
      "- `그리고` 접속어",
      "- 결정: 즉시 반영",
      "- 값이 바뀜, 그리고 또",
      "그리고 값이 바뀜",
      "  그래서 값이 바뀜",
      "### D1. 그리고 카드",
      "| D1 | 그리고 |",
    ])("passes %j", (line) => {
      expect(leadingConnective(line)).toBeUndefined();
    });
  });

  describe("a line is at most 120 columns wide", () => {
    it.each([
      ["", 0],
      ["abc", 3],
      ["한글", 4],
      ["a한b", 4],
      ["`한글`", 6],
      ["漢字", 4],
      ["ＡＢ", 4],
      ["가\u0301", 2],
      ["a\u200bb", 2],
      ["→·…", 3],
    ])("measures %j as %i", (text, width) => {
      expect(displayWidth(text)).toBe(width);
    });

    it("passes 120 columns and fails 121, whatever the script", () => {
      const hangul = (n: number) => `- 결정: ${"가".repeat(n)}`;
      const exact = "a".repeat(120);
      const mixed = `${"가".repeat(59)}${"a".repeat(2)}`;

      expect(displayWidth(hangul(56))).toBe(120);
      expect(found(hangul(56))).toEqual([]);
      expect(found(hangul(57))).toEqual(["1: the line is 122 wide, over 120; Hangul counts 2"]);
      expect(found(exact)).toEqual([]);
      expect(found(`${exact}a`)).toEqual(["1: the line is 121 wide, over 120; Hangul counts 2"]);
      expect(found(mixed)).toEqual([]);
      expect(found(`${mixed}a`)).toEqual(["1: the line is 121 wide, over 120; Hangul counts 2"]);
      expect(MAX_DISPLAY_WIDTH).toBe(120);
    });

    it("counts a code span in full", () => {
      const text = `- 결정: \`${"x".repeat(115)}\``;

      expect(found(text)).toEqual(["1: the line is 125 wide, over 120; Hangul counts 2"]);
    });

    it("measures a heading and a table row too, and skips a fenced block", () => {
      const heading = `### D1. ${"가".repeat(57)}`;
      const row = `| D1 | ${"가".repeat(57)} |`;
      const fenced = `\`\`\`\n${"가".repeat(70)}\n\`\`\``;

      expect(found(heading)).toEqual(["1: the line is 122 wide, over 120; Hangul counts 2"]);
      expect(found(row)).toEqual(["1: the line is 123 wide, over 120; Hangul counts 2"]);
      expect(found(fenced)).toEqual([]);
    });
  });

  describe("a banned word stays out of prose", () => {
    it.each([
      ["Status", "Status 필드 하나"],
      ["상태:", "- 상태: 승인"],
      ["Updated", "Updated 2026-12-01"],
      ["다시 볼 조건", "다시 볼 조건 기록"],
      ["Open:", "Open: 남은 질문"],
      ["후속", "후속 작업 기록"],
      ["TODO", "TODO 남김"],
      ["아직", "아직 구현 안 함"],
      ["예정", "다음 달 출시 예정"],
    ])("fails %s", (word, line) => {
      expect(bannedWords(line)).toEqual([word]);
    });

    it.each([
      "`Status`",
      "`상태:`",
      "`Updated`·`last-updated`",
      "`다시 볼 조건`",
      "`Open:`",
      "`후속 작업`",
      "`TODO`",
      "`아직`",
      "`예정`",
    ])("passes %s inside a code span", (line) => {
      expect(bannedWords(`- 결정: ${line} 금지`)).toEqual([]);
    });

    it.each([
      "`HttpStatus`와 HttpStatus 열거",
      "status 필드",
      "상태 필드, 상태가 바뀜",
      "상태 값: 승인",
      "ReOpen: 신호",
      "TODOs 목록",
      "Updater 클래스",
      "다시 볼 수 있음",
      "Open 상태",
    ])("passes %j", (line) => {
      expect(bannedWords(line)).toEqual([]);
    });

    it("names each banned word once per line, and skips the one inside a code span", () => {
      expect(bannedWords("`TODO` 와 TODO 와 아직 와 예정")).toEqual(["TODO", "아직", "예정"]);
    });

    it("reports each banned word on its line", () => {
      const text = swap(GOOD, "- 결정: 샘플 결정", "- 결정: 샘플 결정, 후속 작업은 아직");

      expect(found(text)).toEqual([
        `${lineNo(text, "후속")}: the banned word "후속" outside a code span`,
        `${lineNo(text, "후속")}: the banned word "아직" outside a code span`,
      ]);
    });
  });

  it("reports the rules of one line together, each on its line", () => {
    const text = swap(GOOD, "- 결정: 첫째 결정을 함", "- 결정: 그래서 예정대로 진행한다");

    expect(found(text)).toEqual([
      `${lineNo(text, "그래서")}: the line ends in the declarative ending "진행한다"`,
      `${lineNo(text, "그래서")}: the bullet starts with the connective "그래서"`,
      `${lineNo(text, "그래서")}: the banned word "예정" outside a code span`,
    ]);
  });
});

describe("the ADRs in docs/decisions are Korean kaejosik prose", () => {
  const adrs = filesUnder("docs/decisions").filter((f) => /\/\d{4}-[^/]+\.md$/.test(f));

  it("hold at least one ADR", () => {
    expect(adrs.length).toBeGreaterThan(0);
  });

  it.each(adrs)("%s", (file) => {
    const violations = koreanViolations(readSource(file), file);

    expect(violations).toEqual([]);
  });
});
