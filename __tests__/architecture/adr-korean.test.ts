import {
  MAX_DISPLAY_WIDTH,
  bannedWords,
  displayWidth,
  endsInDa,
  koreanViolations,
  sentencesOf,
} from "../helpers/architecture/adr-korean";

const FILE = "docs/decisions/0042-sample-decision.md";

const GOOD = [
  "# 0042. 샘플을 정한다",
  "",
  "- 문제: 샘플 문제가 `버그`다.",
  "- 결정: 샘플을 정한다.",
  "",
  "## 결정",
  "",
  "### D1. 무엇을 정하나",
  "",
  "- 결정: 첫째를 정한다. 둘째는 두지 않는다.",
  "- 이유: 수치 3개가 있다 (2026-12-01).",
  "- 예: `Status` 열 하나를 쓴다.",
  "- 제외: 둘 다 정하기. 비용이 두 배다.",
  "",
  "| 무엇 | 예 |",
  "| --- | --- |",
  "| 정리 | 그대로 |",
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
    const text = swap(GOOD, "- 결정: 샘플을 정한다.", "- 결정: 샘플 결정");

    expect(koreanViolations(text, FILE)).toEqual([
      `${FILE}:${lineNo(text, "샘플 결정")}: 결정 holds a sentence that does not end in ~다. Fix: write full sentences that end in ~다; only the option that opens 제외 may be a phrase`,
    ]);
  });

  describe("a labelled line holds full sentences", () => {
    it.each(["값을 쓴다", "값을 쓴다.", "값은 `x`다.", "값을 쓴다 (`LiveEtaDeps`).", "값을 쓴다(2026-12-01).", '"값을 쓴다."'])("ends in ~다: %j", (sentence) => {
      expect(endsInDa(sentence)).toBe(true);
    });

    it.each(["값을 씀", "값 저장", "값을 쓴다 `x`", "마지막은 `쓴다`", "값을 쓰나?", ""])("does not end in ~다: %j", (sentence) => {
      expect(endsInDa(sentence)).toBe(false);
    });

    it.each(["문제", "결정", "이유", "예", "한계"])("checks each sentence of a %s line", (label) => {
      const problem = `1: ${label} holds a sentence that does not end in ~다`;

      expect(found(`- ${label}: 값을 쓴다. 그래서 값이 남는다.`)).toEqual([]);
      expect(found(`- ${label}: 값 저장. 값이 남는다.`)).toEqual([problem]);
      expect(found(`- ${label}: 값이 남는다. 값 저장.`)).toEqual([problem]);
    });

    it("lets the option that opens 제외 be a phrase, and not the reason", () => {
      expect(found("- 제외: 값을 저장하기. 비용이 두 배다.")).toEqual([]);
      expect(found("- 제외: 값을 저장하기.")).toEqual(["1: 제외 holds a sentence that does not end in ~다"]);
    });

    it("leaves a heading and a table cell free to be a phrase", () => {
      expect(found("### D1. 무엇을 저장하나\n\n| 무엇 | 예 |\n| --- | --- |\n| 정리 | 그대로 |")).toEqual([]);
    });
  });

  describe("a line or a cell holds at most two sentences", () => {
    it.each([
      ["하나다.", 1],
      ["하나다. 둘이다.", 2],
      ["하나다. 둘이다. 셋이다", 3],
      ["Node.js 26.1을 쓴다. `a. b. c`는 하나다.", 2],
      ["하나인가? 둘이다! 셋이다.", 3],
    ])("counts %j as %i", (text, count) => {
      expect(sentencesOf(text)).toHaveLength(count);
    });

    it("fails a third sentence, and counts each cell on its own", () => {
      expect(found("- 결정: 하나다. 둘이다. 셋이다.")).toEqual(["1: 3 sentences in one line"]);
      expect(found("| 하나다. 둘이다. | 셋이다. 넷이다. |")).toEqual([]);
      expect(found("| 하나다. 둘이다. 셋이다. | 넷이다. |")).toEqual(["1: 3 sentences in one line"]);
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
      const hangul = (n: number) => `- 결정: ${"가".repeat(n - 1)}다`;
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
      const text = `- 결정: \`${"x".repeat(115)}\`다`;

      expect(found(text)).toEqual(["1: the line is 127 wide, over 120; Hangul counts 2"]);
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
      const text = swap(GOOD, "- 결정: 샘플을 정한다.", "- 결정: 후속 작업은 아직 없다.");

      expect(found(text)).toEqual([
        `${lineNo(text, "후속")}: the banned word "후속" outside a code span`,
        `${lineNo(text, "후속")}: the banned word "아직" outside a code span`,
      ]);
    });
  });

  it("reports the rules of one line together, each on its line", () => {
    const text = swap(GOOD, "- 결정: 첫째를 정한다. 둘째는 두지 않는다.", "- 결정: 하나다. 둘이다. 예정대로 진행");

    expect(found(text)).toEqual([
      `${lineNo(text, "예정")}: 3 sentences in one line`,
      `${lineNo(text, "예정")}: 결정 holds a sentence that does not end in ~다`,
      `${lineNo(text, "예정")}: the banned word "예정" outside a code span`,
    ]);
  });
});
