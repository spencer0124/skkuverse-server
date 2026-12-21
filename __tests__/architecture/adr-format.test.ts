import {
  ADR_DIR,
  ADR_TEMPLATE,
  adrViolations,
  exemptionViolations,
  expectedIndexTable,
  isAdrFile,
  repoPathsIn,
} from "../helpers/architecture/adr-format";
import { filesUnder, readSource } from "../helpers/architecture/tree";

const FILE = "docs/decisions/0042-sample-decision.md";

const GOOD = [
  "# 0042. 샘플 결정",
  "",
  "- 문제: 샘플 문제",
  "- 결정: 샘플 결정",
  "- 측정: 2026-12-01, 샘플 범위",
  "",
  "| ID | 결정 |",
  "| --- | --- |",
  "| D1 | 첫째 카드 |",
  "| D2 | 둘째 카드 |",
  "| D3 | 셋째 카드 |",
  "| D4 | 넷째 카드 |",
  "",
  "## 결정",
  "",
  "### D1. 첫째 카드",
  "",
  "- 결정: 첫째 결정",
  "  - 세부 하나",
  "- 근거: 수치 한 줄",
  "- 감수: 비용 하나",
  "- 기각: 기각한 안",
  "  - 기각 이유",
  "",
  "### D2. 둘째 카드",
  "",
  "- 결정: 둘째 결정",
  "",
  "### D3. 셋째 카드",
  "",
  "- 결정: 셋째 결정",
  "",
  "### D4. 넷째 카드",
  "",
  "- 결정: 넷째 결정",
  "",
  "<details><summary>저장소 밖 방법</summary>",
  "",
  "짧은 방법",
  "</details>",
  "",
].join("\n");

const SMALL = [
  "# 0042. 샘플 결정",
  "",
  "- 문제: 샘플 문제",
  "- 결정: 샘플 결정",
  "",
  "## 결정",
  "",
  "### D1. 첫째 카드",
  "",
  "- 결정: 첫째 결정",
  "",
  "### D3. 셋째 카드",
  "",
  "- 결정: 셋째 결정",
  "",
].join("\n");

const TEMPLATE = [
  "# NNNN. <결정을 말하는 제목>",
  "",
  "- 문제: <문제>",
  "- 결정: <결정>",
  "",
  "| ID | 결정 |",
  "| --- | --- |",
  "| D1 | <카드 제목> |",
  "",
  "## 결정",
  "",
  "### D1. <카드 제목: 결정 한 줄>",
  "",
  "- 결정: <필수>",
  "",
].join("\n");

function swap(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`fixture lacks ${JSON.stringify(from)}`);
  return text.replace(from, to);
}

const lineNo = (text: string, needle: string) => text.split("\n").findIndex((l) => l.includes(needle)) + 1;
const lastLineNo = (text: string, needle: string) => text.split("\n").map((l) => l.includes(needle)).lastIndexOf(true) + 1;
const messages = (text: string, file = FILE, template = false) => adrViolations(text, { file, template });
const found = (text: string, file = FILE, template = false) =>
  messages(text, file, template).map((m) => m.replace(`${file}:`, "").replace(/\. Fix: [\s\S]*$/, ""));
const fixOf = (message: string) => /\. Fix: ([\s\S]*)$/.exec(message)?.[1];

describe("ADR format rules apply as specified", () => {
  it("passes a conforming ADR, with and without an index table", () => {
    expect(messages(GOOD)).toEqual([]);
    expect(messages(SMALL)).toEqual([]);
  });

  it("names the file, the line and the fix in every message", () => {
    const text = swap(GOOD, "- 감수: 비용 하나", "- 배경: 사정");

    const violations = messages(text);

    expect(violations).toEqual([
      `${FILE}:${lineNo(text, "- 배경")}: the card label 배경 is not allowed. Fix: use only 결정, 근거, 감수, 기각; 측정 belongs to the head`,
    ]);
  });

  it("gives every violation below a fix", () => {
    const mutants = [
      swap(GOOD, "# 0042.", "# 0043."),
      swap(GOOD, "- 문제: 샘플 문제\n", ""),
      swap(GOOD, "## 결정", "## 배경"),
      swap(GOOD, "### D2.", "### D1."),
      swap(GOOD, "- 근거: 수치 한 줄", "- 근거: 수치 한 줄\n  - 하위"),
      swap(GOOD, "| D2 | 둘째 카드 |\n", ""),
      swap(GOOD, "</details>", "</details>\n- 결정: 뒤"),
      swap(GOOD, "# 0042. 샘플 결정", "---\ntitle: x\n---\n# 0042. 샘플 결정"),
      swap(GOOD, "짧은 방법", "[x](y)"),
    ];

    const all = mutants.flatMap((text) => messages(text));

    expect(all.length).toBeGreaterThanOrEqual(mutants.length);
    expect(all.filter((m) => (fixOf(m) ?? "").trim() === "")).toEqual([]);
  });

  describe("the title and the file name", () => {
    it.each([
      ["a title number that differs from the file name", "# 0042.", "# 0043.", [["1", "the title number 0043 differs from the file name number 0042"]]],
      ["a title without the number", "# 0042. 샘플 결정", "# 샘플 결정", [["1", 'the title "샘플 결정" lacks the form "NNNN. <title>"']]],
      ["a title number without the dot", "# 0042. 샘플 결정", "# 0042 샘플 결정", [["1", 'the title "0042 샘플 결정" lacks the form "NNNN. <title>"']]],
    ])("fails %s", (_name, from, to, expected) => {
      const text = swap(GOOD, from, to);

      const violations = found(text);

      expect(violations).toEqual(expected.map(([line, problem]) => `${line}: ${problem}`));
    });

    it.each([
      ["docs/decisions/42-sample.md", "42-sample.md"],
      ["docs/decisions/0042-Sample.md", "0042-Sample.md"],
      ["docs/decisions/0042_sample.md", "0042_sample.md"],
      ["docs/decisions/_template.md", "_template.md"],
    ])("fails the file name in %s", (file, base) => {
      const violations = found(GOOD, file);

      expect(violations).toEqual([`1: the file name "${base}" does not follow the ADR file name`]);
    });

    it("fails a second H1 and a title that is not the first line", () => {
      const second = swap(GOOD, "<details>", "# 또 하나\n\n<details>");
      const late = swap(GOOD, "# 0042. 샘플 결정\n\n- 문제", "첫 줄\n\n# 0042. 샘플 결정\n\n- 문제");

      expect(found(second)).toEqual([`${lineNo(second, "# 또 하나")}: a second H1 "또 하나"`]);
      expect(found(late)).toContain(`${lineNo(late, "첫 줄")}: the title is not the first line`);
    });

    it("fails a file with no title", () => {
      const text = swap(GOOD, "# 0042. 샘플 결정\n", "");

      expect(found(text)).toContain("1: no H1 title");
    });
  });

  describe("the head", () => {
    it.each([
      ["a missing 문제", "- 문제: 샘플 문제\n", "", ["3: the head lacks `- 문제:` before `- 결정:`"]],
      ["a missing 결정", "- 결정: 샘플 결정\n", "", ["4: the head lacks `- 결정:` before `- 측정:`"]],
      ["an empty 문제", "- 문제: 샘플 문제", "- 문제:", ["3: the head label 문제 has no text"]],
      ["a head sub-bullet", "- 결정: 샘플 결정\n", "- 결정: 샘플 결정\n  - 하위\n", ['5: the head line "- 하위" is not a 문제, 결정 or 측정 bullet']],
      ["a head paragraph", "- 문제: 샘플 문제", "배경 설명\n- 문제: 샘플 문제", ['3: the head line "배경 설명" is not a 문제, 결정 or 측정 bullet']],
      ["a continuation line", "- 문제: 샘플 문제", "- 문제: 샘플 문제\n  이어지는 줄", ['4: the head line "이어지는 줄" is not a 문제, 결정 or 측정 bullet']],
      ["another head label", "- 측정: 2026-12-01, 샘플 범위", "- 배경: 사정", ['5: the head line "- 배경: 사정" is not a 문제, 결정 or 측정 bullet']],
    ])("fails %s", (_name, from, to, expected) => {
      const text = swap(GOOD, from, to);

      const violations = found(text);

      expect(violations).toEqual(expected);
    });

    it("fails 결정 before 문제 and a repeated label", () => {
      const reversed = swap(GOOD, "- 문제: 샘플 문제\n- 결정: 샘플 결정", "- 결정: 샘플 결정\n- 문제: 샘플 문제");
      const repeated = swap(GOOD, "- 결정: 샘플 결정\n", "- 결정: 샘플 결정\n- 결정: 또\n");

      expect(found(reversed)).toEqual([
        "3: the head lacks `- 문제:` before `- 결정:`",
        "4: the head label 문제 repeats or comes out of order",
      ]);
      expect(found(repeated)).toEqual(["5: the head label 결정 repeats or comes out of order"]);
    });

    it("fails a head with neither line", () => {
      const text = swap(GOOD, "- 문제: 샘플 문제\n- 결정: 샘플 결정\n- 측정: 2026-12-01, 샘플 범위\n", "");

      expect(found(text)).toEqual(["1: the head lacks `- 문제: …` and `- 결정: …`"]);
    });

    it("passes the optional 측정 line absent and present", () => {
      const without = swap(GOOD, "- 측정: 2026-12-01, 샘플 범위\n", "");

      expect(messages(without)).toEqual([]);
      expect(messages(GOOD)).toEqual([]);
    });

    it("fails text between the index table and the 결정 heading", () => {
      const text = swap(GOOD, "| D4 | 넷째 카드 |\n", "| D4 | 넷째 카드 |\n\n끼어든 문단\n");

      const violations = found(text);

      expect(violations).toEqual([`${lineNo(text, "끼어든")}: text between the index table and \`## 결정\`: "끼어든 문단"`]);
    });
  });

  describe("the headings", () => {
    it("fails an H2 other than 결정", () => {
      const text = swap(GOOD, "## 결정", "## 배경\n\n## 결정");

      expect(found(text)).toEqual([`${lineNo(text, "## 배경")}: the H2 "배경" is not allowed`]);
    });

    it("fails a second 결정 heading and a missing one", () => {
      const twice = swap(GOOD, "### D4.", "## 결정\n\n### D4.");
      const none = swap(GOOD, "## 결정\n\n", "");

      expect(found(twice)).toEqual([`${lastLineNo(twice, "## 결정")}: a second \`## 결정\``]);
      expect(found(none)).toEqual([`${none.split("\n").length - 1}: no \`## 결정\` heading`]);
    });

    it("fails a card above the 결정 heading", () => {
      const text = swap(SMALL, "## 결정\n\n### D1. 첫째 카드", "### D1. 첫째 카드\n\n- 결정: 위\n\n## 결정\n\n### D2. 둘째 카드");

      expect(found(text)).toEqual([`${lineNo(text, "### D1.")}: D1 sits above \`## 결정\``]);
    });
  });

  describe("the cards", () => {
    it("fails a repeated D number and names the first line", () => {
      const text = swap(SMALL, "### D3. 셋째 카드", "### D1. 셋째 카드");

      const violations = found(text);

      expect(violations).toEqual([`${lineNo(text, "### D1. 셋째")}: D1 repeats the card on line ${lineNo(text, "### D1. 첫째")}`]);
    });

    it("passes a gap in the D numbers and any order", () => {
      const text = swap(swap(SMALL, "### D1.", "### D9."), "### D3.", "### D2.");

      expect(messages(text)).toEqual([]);
    });

    it.each([
      ["a number without the dot", "### D3. 셋째 카드", "### D3 셋째 카드", '"### D3 셋째 카드"'],
      ["a card without a number", "### D3. 셋째 카드", "### 셋째 카드", '"### 셋째 카드"'],
      ["a lowercase d", "### D3. 셋째 카드", "### d3. 셋째 카드", '"### d3. 셋째 카드"'],
      ["a zero D number", "### D3. 셋째 카드", "### D0. 셋째 카드", '"### D0. 셋째 카드"'],
      ["an H4", "- 결정: 셋째 결정", "#### 세부\n\n- 결정: 셋째 결정", '"#### 세부"'],
    ])("fails %s", (_name, from, to, heading) => {
      const text = swap(SMALL, from, to);

      const violations = found(text).filter((m) => m.includes("is not a card"));

      expect(violations).toEqual([`${lineNo(text, heading.slice(1, -1))}: the heading ${heading} is not a card`]);
    });

    it("fails a card heading with no blank line after it", () => {
      const text = swap(SMALL, "### D1. 첫째 카드\n\n", "### D1. 첫째 카드\n");

      expect(found(text)).toEqual([`${lineNo(text, "### D1.")}: no blank line after "### D1. 첫째 카드"`]);
    });

    it("fails a card heading that ends the file", () => {
      const text = swap(SMALL, "### D3. 셋째 카드\n\n- 결정: 셋째 결정\n", "### D3. 셋째 카드");

      expect(found(text)).toEqual([
        `${lineNo(text, "### D3.")}: no blank line after "### D3. 셋째 카드"`,
        `${lineNo(text, "### D3.")}: D3 has no \`- 결정:\` bullet`,
      ]);
    });
  });

  describe("the card bullets", () => {
    it.each([
      ["an unknown label", "- 감수: 비용 하나", "- 배경: 사정", "the card label 배경 is not allowed"],
      ["a 측정 bullet in a card", "- 감수: 비용 하나", "- 측정: 2026-12-01", "the card label 측정 is not allowed"],
      ["a bullet with no label", "- 감수: 비용 하나", "- 그냥 한 줄", 'the bullet "- 그냥 한 줄" has no label'],
      ["a label with no space after the colon", "- 감수: 비용 하나", "- 감수:비용", "`- 감수:` is not followed by a space"],
      ["a label with no text", "- 감수: 비용 하나", "- 감수:", "`- 감수:` has no text"],
      ["a paragraph", "- 감수: 비용 하나", "문단 한 줄", 'the card line "문단 한 줄" is not a labelled bullet'],
      ["a numbered item", "- 감수: 비용 하나", "1. 번호 항목", 'the card line "1. 번호 항목" is not a labelled bullet'],
      ["a continuation line", "- 감수: 비용 하나", "- 감수: 비용 하나\n  이어지는 줄", 'the card line "이어지는 줄" is not a labelled bullet'],
      ["a table row", "- 감수: 비용 하나", "| 가 | 나 |", 'the card line "| 가 | 나 |" is not a labelled bullet'],
    ])("fails %s", (_name, from, to, problem) => {
      const text = swap(GOOD, from, to);

      const violations = found(text);

      expect(violations).toEqual([`${lastLineNo(text, to.split("\n").pop()!)}: ${problem}`]);
    });

    it("requires 결정 in every card", () => {
      const text = swap(GOOD, "### D2. 둘째 카드\n\n- 결정: 둘째 결정", "### D2. 둘째 카드\n\n- 근거: 한 줄");

      expect(found(text)).toEqual([`${lineNo(text, "### D2.")}: D2 has no \`- 결정:\` bullet`]);
    });

    it("passes each optional label alone, and several 결정 and 기각 bullets in one card", () => {
      const many = swap(SMALL, "- 결정: 첫째 결정\n", "- 결정: 첫째 결정\n- 결정: 또 하나\n- 기각: 안 하나\n  - 이유\n- 기각: 안 둘\n  - 이유\n");

      expect(messages(many)).toEqual([]);
    });

    it("fails a sub-bullet under 근거, at any depth", () => {
      const one = swap(GOOD, "- 근거: 수치 한 줄", "- 근거: 수치 한 줄\n  - 하위");
      const deep = swap(GOOD, "- 근거: 수치 한 줄", "- 근거: 수치 한 줄\n    - 깊은 하위");

      expect(found(one)).toEqual([`${lineNo(one, "  - 하위")}: 근거 has a sub-bullet`]);
      expect(found(deep)).toEqual([`${lineNo(deep, "깊은 하위")}: 근거 has a sub-bullet`]);
    });

    it("passes sub-bullets under 결정, 감수 and 기각, and a nested one", () => {
      const text = swap(GOOD, "- 감수: 비용 하나", "- 감수: 비용 하나\n  - 세부\n    - 더 깊은 세부");

      expect(messages(text)).toEqual([]);
    });

    it("fails a sub-bullet with no label above it", () => {
      const text = swap(GOOD, "### D2. 둘째 카드\n\n", "### D2. 둘째 카드\n\n  - 떠 있는 하위\n");

      expect(found(text)).toEqual([`${lineNo(text, "떠 있는 하위")}: a sub-bullet with no label above it`]);
    });
  });

  describe("the index table", () => {
    const table = "| ID | 결정 |\n| --- | --- |\n| D1 | 첫째 카드 |\n| D2 | 둘째 카드 |\n| D3 | 셋째 카드 |\n| D4 | 넷째 카드 |";

    it("prints the expected table, with a pipe in a title escaped", () => {
      const cards = [
        { id: 1, title: "첫째" },
        { id: 3, title: "a|b" },
      ];

      expect(expectedIndexTable(cards)).toBe("| ID | 결정 |\n| --- | --- |\n| D1 | 첫째 |\n| D3 | a\\|b |");
    });

    it("prints the expected table, with a backslash in a title escaped before a pipe", () => {
      const cards = [{ id: 2, title: "a\\|b" }];

      expect(expectedIndexTable(cards)).toBe("| ID | 결정 |\n| --- | --- |\n| D2 | a\\\\\\|b |");
    });

    it("is required from four cards, and the message prints the table to add", () => {
      const text = swap(GOOD, `${table}\n\n`, "");

      const violations = messages(text);

      expect(violations).toHaveLength(1);
      expect(violations[0]).toContain(`${FILE}:${lineNo(text, "## 결정")}: 4 cards need an index table, and none sits above \`## 결정\`. Fix: add this above \`## 결정\`:\n${table}`);
    });

    it("is not allowed below four cards", () => {
      const withTable = swap(swap(GOOD, "| D4 | 넷째 카드 |\n", ""), "### D4. 넷째 카드\n\n- 결정: 넷째 결정\n\n", "");
      const withoutTable = swap(withTable, "| ID | 결정 |\n| --- | --- |\n| D1 | 첫째 카드 |\n| D2 | 둘째 카드 |\n| D3 | 셋째 카드 |\n\n", "");

      expect(found(withTable)).toEqual([`${lineNo(withTable, "| ID |")}: an index table with 3 cards; the table appears from 4 cards`]);
      expect(messages(withoutTable)).toEqual([]);
    });

    it.each([
      ["a different title", "| D2 | 둘째 카드 |", "| D2 | 둘째 |", "index row 2 is `| D2 | 둘째 |`, expected `| D2 | 둘째 카드 |`"],
      ["a different id", "| D3 | 셋째 카드 |", "| D5 | 셋째 카드 |", "index row 3 is `| D5 | 셋째 카드 |`, expected `| D3 | 셋째 카드 |`"],
      ["a missing last row", "| D4 | 넷째 카드 |\n", "", "index row 4 is no row, expected `| D4 | 넷째 카드 |`"],
      ["an extra row", "| D4 | 넷째 카드 |\n", "| D4 | 넷째 카드 |\n| D5 | 다섯째 |\n", "index row 5 is `| D5 | 다섯째 |`, expected no row"],
      ["swapped rows", "| D1 | 첫째 카드 |\n| D2 | 둘째 카드 |", "| D2 | 둘째 카드 |\n| D1 | 첫째 카드 |", "index row 1 is `| D2 | 둘째 카드 |`, expected `| D1 | 첫째 카드 |`"],
      ["a third column", "| D4 | 넷째 카드 |", "| D4 | 넷째 카드 | 군더더기 |", "index row 4 is `| D4 | 넷째 카드 | 군더더기 |`, expected `| D4 | 넷째 카드 |`"],
    ])("fails %s", (_name, from, to, problem) => {
      const text = swap(GOOD, from, to);

      const violations = messages(text);

      expect(violations).toHaveLength(1);
      expect(violations[0]).toContain(`: ${problem}. Fix: replace the index table with:\n${table}`);
    });

    it("compares a title with a pipe in its escaped form", () => {
      const withPipe = swap(swap(GOOD, "### D2. 둘째 카드", "### D2. 둘째 a|b"), "| D2 | 둘째 카드 |", "| D2 | 둘째 a\\|b |");

      expect(messages(withPipe)).toEqual([]);
    });

    it("fails a second index table", () => {
      const text = swap(GOOD, "\n## 결정", "\n| ID | 결정 |\n| --- | --- |\n| D1 | 첫째 카드 |\n\n## 결정");

      expect(found(text)).toEqual([`${lastLineNo(text, "| ID | 결정 |")}: a second index table`]);
    });
  });

  describe("the details block", () => {
    it("passes a block at the end of a card, with free content, and one in a code span", () => {
      const free = swap(GOOD, "짧은 방법", "- 라벨 없는 줄\n| 표 | 행 |\n```\n코드\n```");
      const span = swap(GOOD, "- 근거: 수치 한 줄", "- 근거: `<details>` 블록은 카드 끝");

      expect(messages(free)).toEqual([]);
      expect(messages(span)).toEqual([]);
    });

    it("passes a one-line block", () => {
      const text = swap(GOOD, "<details><summary>저장소 밖 방법</summary>\n\n짧은 방법\n</details>", "<details><summary>방법</summary>방법</details>");

      expect(messages(text)).toEqual([]);
    });

    it("fails text after the block closes", () => {
      const text = swap(GOOD, "</details>", "</details>\n\n- 감수: 뒤에 붙음");

      expect(found(text)).toEqual([`${lineNo(text, "뒤에 붙음")}: text after </details>: "- 감수: 뒤에 붙음"`]);
    });

    it("fails a block in the middle of a card", () => {
      const text = swap(GOOD, "- 근거: 수치 한 줄", "<details><summary>방법</summary>\n\n짧은 방법\n</details>\n\n- 근거: 수치 한 줄");

      expect(found(text)).toEqual([`${lineNo(text, "- 근거: 수치 한 줄")}: text after </details>: "- 근거: 수치 한 줄"`]);
    });

    it("fails a block that never closes", () => {
      const text = swap(GOOD, "짧은 방법\n</details>\n", "짧은 방법\n");

      expect(found(text)).toEqual([`${lineNo(text, "<details>")}: <details> never closes`]);
    });

    it("fails a block in the head or between the table and the first card", () => {
      const head = swap(GOOD, "- 측정: 2026-12-01, 샘플 범위", "<details><summary>방법</summary>x</details>");
      const between = swap(GOOD, "## 결정\n\n", "## 결정\n\n<details><summary>방법</summary>x</details>\n\n");

      expect(found(head)).toEqual([`5: the head line "<details><summary>방법</summary>x</details>" is not a 문제, 결정 or 측정 bullet`]);
      expect(found(between)).toEqual([
        `${lineNo(between, "<details><summary>방법</summary>x</details>")}: text between \`## 결정\` and the first card: "<details><summary>방법</summary>x</details>"`,
      ]);
    });
  });

  describe("frontmatter, links and paths", () => {
    it("fails frontmatter", () => {
      const text = `---\ntitle: x\n---\n${GOOD}`;

      expect(found(text)).toEqual(["1: the file has frontmatter"]);
    });

    it.each([
      ["an inline link", "[ADR 0019](0019-bus-live-api.md)"],
      ["an image", "![그림](a.png)"],
      ["a reference definition", "[a]: https://example.com"],
      ["an autolink", "<https://example.com>"],
    ])("fails %s", (_name, link) => {
      const text = swap(GOOD, "짧은 방법", link);

      const violations = found(text).filter((m) => m.includes("markdown link"));

      expect(violations).toEqual([`${lineNo(text, link)}: the markdown link ${JSON.stringify(link)}`]);
    });

    it("passes a link-shaped code span and a bare URL", () => {
      const text = swap(GOOD, "- 감수: 비용 하나", "- 감수: `[a](b)`와 https://example.com 주소");

      expect(messages(text)).toEqual([]);
    });

    it.each([
      ["a source path in a code span", "`src/infra/config.ts`", ["src/infra/config.ts"]],
      ["a source folder path", "`src/bus/eta`", ["src/bus/eta"]],
      ["a doc path in plain text", "docs/decisions/0019-bus-live-api.md 참고", ["docs/decisions/0019-bus-live-api.md"]],
      ["a script path", "`scripts/run.js`", ["scripts/run.js"]],
      ["a test path", "`__tests__/architecture/naming.test.ts`", ["__tests__/architecture/naming.test.ts"]],
      ["a hidden folder path", "`.github/workflows/ci.yml`", [".github/workflows/ci.yml"]],
      ["a relative path", "`../decisions/0019-x.md`", ["../decisions/0019-x.md"]],
      ["a path with a trailing slash", "`src/bus/`", ["src/bus/"]],
      ["a bare file name", "`package.json`의 `engines`", ["package.json"]],
      ["a bare dotfile", "`.conventions.json`", [".conventions.json"]],
      ["a file name ending the line", "설정은 jest.setup.ts.", ["jest.setup.ts"]],
      ["two paths", "`src/a/b.ts`와 `src/a/c.ts`", ["src/a/b.ts", "src/a/c.ts"]],
    ])("finds %s", (_name, text, expected) => {
      expect(repoPathsIn(text)).toEqual(expected);
    });

    it.each([
      ["a top-level folder name", "`src/`와 `docs/`와 `scripts/`와 `dist/`"],
      ["a route", "`GET /bus/stops/:stopId`와 `/internal/notices/dispatch-pending`"],
      ["a route with an extension", "`/map/overlays/shapes.json`"],
      ["a URL", "`https://example.com/a/b.json`와 `http://127.0.0.1`"],
      ["a package name", "`rrule.js`, `Node.js`, `@scope/pkg`, `@typescript-eslint/no-magic-numbers`"],
      ["a naming template", "소스 옆 `<name>.spec.ts`"],
      ["a ratio and a date", "수업일수 1/4, 2026-12-01, `and/or`"],
      ["an upstream method", "`busRouteInfo/getStaionByRoute`와 `buslocationservice/v2/getBusLocationListv2`"],
      ["a decision citation", "ADR 0019 D5"],
      ["a folder with no root", "`core/`와 `_shared/`와 `academic/`"],
    ])("passes %s", (_name, text) => {
      expect(repoPathsIn(text)).toEqual([]);
    });

    it("reports a path on its line, with the fix", () => {
      const text = swap(GOOD, "- 감수: 비용 하나", "- 감수: `src/infra/config.ts`가 읽음");

      const violations = messages(text);

      expect(violations).toEqual([
        `${FILE}:${lineNo(text, "src/infra")}: the repository path "src/infra/config.ts". Fix: name what it holds (the module, class or constant) instead of where it lives`,
      ]);
    });

    it("skips a fenced block and an HTML comment", () => {
      const text = swap(GOOD, "짧은 방법", "```\nsrc/infra/config.ts\n```\n<!-- src/a/b.ts -->");

      expect(messages(text)).toEqual([]);
    });
  });

  describe("the template", () => {
    it("passes with the placeholder number and one card with its index table", () => {
      expect(messages(TEMPLATE, ADR_TEMPLATE, true)).toEqual([]);
    });

    it("fails the template without its index table, or with the wrong id", () => {
      const without = swap(TEMPLATE, "| ID | 결정 |\n| --- | --- |\n| D1 | <카드 제목> |\n\n", "");
      const wrong = swap(TEMPLATE, "| D1 |", "| D2 |");

      expect(found(without, ADR_TEMPLATE, true)).toEqual([`${lineNo(without, "## 결정")}: the template shows the index table, and none sits above \`## 결정\``]);
      expect(found(wrong, ADR_TEMPLATE, true)).toEqual([`${lineNo(wrong, "| D2 |")}: index row 1 is \`| D2 | <카드 제목> |\`, expected \`| D1 | <카드 제목: 결정 한 줄> |\``]);
    });

    it("fails a template filed under a numbered name, and a numbered ADR that keeps NNNN", () => {
      expect(found(TEMPLATE, FILE, false)).toContain("1: the title number NNNN differs from the file name number 0042");
      expect(found(GOOD, ADR_TEMPLATE, true)).toEqual(["1: the title number 0042 differs from the file name number NNNN"]);
    });
  });
});

describe("ADR file names", () => {
  it.each([
    ["docs/decisions/0042-sample-decision.md", true],
    ["docs/decisions/0001-a.md", true],
    ["docs/decisions/_template.md", false],
    ["docs/decisions/README.md", false],
    ["docs/decisions/42-x.md", false],
    ["docs/decisions/sub/0042-x.md", false],
    ["docs/explanation/0042-x.md", false],
  ])("treats %s as an ADR: %s", (file, expected) => {
    expect(isAdrFile(file)).toBe(expected);
  });
});

describe("the frontmatter exemption list", () => {
  const conventions = (paths: string[]) => `{\n  "language": {},\n  "frontmatterExempt": ${JSON.stringify(paths)}\n}\n`;

  it("passes when every ADR path is listed", () => {
    const text = conventions(["docs/decisions/0001-a.md", "docs/decisions/0002-b.md"]);

    expect(exemptionViolations(["docs/decisions/0001-a.md", "docs/decisions/0002-b.md"], text)).toEqual([]);
  });

  it("names the unlisted path, the list's line and the fix", () => {
    const text = conventions(["docs/decisions/0001-a.md"]);

    const violations = exemptionViolations(["docs/decisions/0001-a.md", "docs/decisions/0002-b.md"], text);

    expect(violations).toEqual([
      '.conventions.json:3: docs/decisions/0002-b.md is not in frontmatterExempt. Fix: add "docs/decisions/0002-b.md" to the frontmatterExempt list, sorted, in the commit that creates the ADR',
    ]);
  });

  it("treats a missing list as every path unlisted", () => {
    const violations = exemptionViolations(["docs/decisions/0001-a.md"], "{}");

    expect(violations).toHaveLength(1);
  });
});

describe("the ADRs in docs/decisions", () => {
  const markdown = filesUnder(ADR_DIR).filter((f) => f.endsWith(".md"));
  const adrs = markdown.filter((f) => f !== ADR_TEMPLATE);

  it("hold the template and at least one ADR", () => {
    expect(markdown).toContain(ADR_TEMPLATE);
    expect(adrs.length).toBeGreaterThan(0);
  });

  it.each(adrs)("%s follows the format", (file) => {
    const violations = adrViolations(readSource(file), { file });

    expect(violations).toEqual([]);
  });

  it("have the template follow the format", () => {
    const violations = adrViolations(readSource(ADR_TEMPLATE), { file: ADR_TEMPLATE, template: true });

    expect(violations).toEqual([]);
  });

  it("are all listed in .conventions.json frontmatterExempt", () => {
    const violations = exemptionViolations(adrs.filter(isAdrFile), readSource(".conventions.json"));

    expect(violations).toEqual([]);
  });
});
