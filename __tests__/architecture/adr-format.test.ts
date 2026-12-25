import { ADR_DIR, ADR_TEMPLATE, adrViolations, isAdrFile, repoPathsIn } from "../helpers/architecture/adr-format";
import { koreanViolations } from "../helpers/architecture/adr-korean";
import { expectAllowlisted, readAllowlist } from "../helpers/architecture/ratchet";
import { filesUnder, readSource } from "../helpers/architecture/tree";

const FILE = "docs/decisions/0042-sample-decision.md";

const GOOD = [
  "# 0042. 샘플을 정한다",
  "",
  "- 문제: 샘플 문제가 있다.",
  "- 결정: 샘플을 정한다.",
  "",
  "```text",
  "* 시작 → _끝_",
  "```",
  "",
  "## 결정",
  "",
  "### D1. 누가 판단하나",
  "",
  "- 결정: 사람이 판단한다. 기계는 `a_b*`만 찾는다.",
  "- 이유: 기계는 뜻을 모른다.",
  "- 예: 값이 0이면 사람이 본다.",
  "- 제외: 기계에 맡기기. 실수도 넘어간다.",
  "- 한계: 사람도 틀린다.",
  "",
  "### D2. 언제 통과하나",
  "",
  "| 작업 | 통과 조건 |",
  "| --- | --- |",
  "| 정리 | 모두 똑같다 |",
  "",
  "- 이유: 기준이 하나다.",
  "",
  "### D3. 동시에 실행하면",
  "",
  "- 결정: 차례로 실행한다.",
  "- 이유: 메모리가 모자란다.",
  "- 예: 둘째는 기다린다.",
  "",
].join("\n");

const cardOf = (n: number) => `### D${n}. 무엇을 하나\n\n- 결정: 한다.\n- 이유: 맞다.\n- 예: 했다.\n`;
const adrOf = (...cards: string[]) => `# 0042. 샘플을 정한다\n\n- 문제: 문제다.\n- 결정: 정한다.\n\n## 결정\n\n${cards.join("\n")}`;
const oneCard = (...lines: string[]) => adrOf(`### D1. 무엇을 하나\n\n${lines.join("\n")}\n`);

function swap(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`fixture lacks ${JSON.stringify(from)}`);
  return text.replace(from, to);
}

const lineNo = (text: string, needle: string) => text.split("\n").findIndex((l) => l.includes(needle)) + 1;
const messages = (text: string, file = FILE, template = false) => adrViolations(text, { file, template });
const found = (text: string, file = FILE, template = false) =>
  messages(text, file, template).map((m) => m.replace(`${file}:`, "").replace(/\. Fix: [\s\S]*$/, ""));

describe("ADR format rules apply as specified", () => {
  it("passes a conforming ADR, with and without the flow", () => {
    const flow = "```text\n* 시작 → _끝_\n```\n\n";

    expect(messages(GOOD)).toEqual([]);
    expect(messages(swap(GOOD, flow, ""))).toEqual([]);
  });

  it.each([
    ["an old label", "- 한계: 사람도 틀린다.", "- 감수: 사람도 틀린다.", "the card label 감수 is not allowed. Fix: write 한계 instead; the labels are 결정, 이유, 예, 제외, 한계"],
    ["a missing reason", "- 이유: 메모리가 모자란다.\n", "", "D3 gives no reason. Fix: add `- 이유: …`, a table column 이유, or a `- 제외: …` line that says why the other option lost"],
    ["a pointer to an ADR", "메모리가 모자란다.", "메모리가 모자란다 (ADR 0011).", 'the pointer "ADR 0011" to a decision. Fix: state the fact itself here; an ADR names no other ADR and no card number'],
    ["bold", "메모리가 모자란다.", "**메모리**가 모자란다.", '"*" outside a code span marks bold or italic. Fix: delete the mark; put a name that holds `*` or `_` in backticks'],
  ])("names the file, the line and the fix for %s", (_name, from, to, message) => {
    const text = swap(GOOD, from, to);
    const line = to === "" ? lineNo(text, "### D3.") : lineNo(text, to);

    expect(messages(text)).toEqual([`${FILE}:${line}: ${message}`]);
  });

  describe("the title and the file name", () => {
    it.each([
      ["a title number that differs from the file name", "# 0042.", "# 0043.", "the title number 0043 differs from the file name number 0042"],
      ["a title without the number", "# 0042. 샘플을 정한다", "# 샘플", 'the title "샘플" lacks the form "NNNN. <title>"'],
    ])("fails %s", (_name, from, to, problem) => {
      expect(found(swap(GOOD, from, to))).toEqual([`1: ${problem}`]);
    });

    it.each(["42-sample.md", "0042-Sample.md", "0042_sample.md", "_template.md"])("fails the file name %s", (base) => {
      expect(found(GOOD, `docs/decisions/${base}`)).toEqual([`1: the file name "${base}" does not follow the ADR file name`]);
    });

    it("fails no title, a second H1 and frontmatter", () => {
      expect(found(swap(GOOD, "# 0042. 샘플을 정한다\n", ""))).toEqual(["1: no H1 title"]);
      expect(found(`${GOOD}\n# 또 하나\n`)).toEqual([`${GOOD.split("\n").length + 1}: a second H1 "또 하나"`]);
      expect(found(`---\ntitle: x\n---\n${GOOD}`)).toEqual(["1: the file has frontmatter"]);
    });
  });

  describe("the head", () => {
    it.each([
      ["a missing 문제", "- 문제: 샘플 문제가 있다.\n", "", ["1: the head holds 결정, expected 문제, 결정"]],
      ["a missing 결정", "- 결정: 샘플을 정한다.\n", "", ["1: the head holds 문제, expected 문제, 결정"]],
      ["a second 결정", "- 결정: 샘플을 정한다.\n", "- 결정: 하나다.\n- 결정: 둘이다.\n", ["1: the head holds 문제, 결정, 결정, expected 문제, 결정"]],
      ["the wrong order", "- 문제: 샘플 문제가 있다.\n- 결정: 샘플을 정한다.\n", "- 결정: 정한다.\n- 문제: 있다.\n", ["1: the head holds 결정, 문제, expected 문제, 결정"]],
      ["an empty line of its own", "- 문제: 샘플 문제가 있다.", "- 문제:", ["3: `- 문제:` has no text"]],
      ["the old 측정 line", "- 결정: 샘플을 정한다.\n", "- 결정: 정한다.\n- 측정: 쟀다.\n", ['5: the head line "- 측정: 쟀다." is not a 문제 or 결정 line']],
      ["a paragraph", "- 결정: 샘플을 정한다.\n", "- 결정: 정한다.\n이어진다.\n", ['5: the head line "이어진다." is not a 문제 or 결정 line']],
      ["an index table", "## 결정\n", "| ID | 결정 |\n\n## 결정\n", ['10: the head line "| ID | 결정 |" is not a 문제 or 결정 line']],
      ["a second flow", "## 결정\n", "```text\n끝\n```\n\n## 결정\n", ["10: a second code block in the head"]],
      ["a flow above the head", "- 문제: 샘플", "```text\n끝\n```\n\n- 문제: 샘플", ["3: the flow sits above a head line", "10: a second code block in the head"]],
    ])("fails %s", (_name, from, to, expected) => {
      expect([...found(swap(GOOD, from, to))].sort()).toEqual([...expected].sort());
    });
  });

  describe("the headings", () => {
    it("fails another H2, a missing 결정 heading and text above the first card", () => {
      const other = swap(GOOD, "## 결정", "## 배경\n\n## 결정");
      const none = swap(GOOD, "## 결정\n\n", "");
      const gap = swap(GOOD, "## 결정\n", "## 결정\n\n끼어든 말이다.\n");

      expect(found(other)).toEqual([`${lineNo(other, "## 배경")}: the H2 "배경" is not allowed`]);
      expect(found(none)).toEqual([`${none.split("\n").length - 1}: no \`## 결정\` heading`]);
      expect(found(gap)).toEqual([`${lineNo(gap, "끼어든")}: text between \`## 결정\` and the first card: "끼어든 말이다."`]);
    });

    it.each(["### 누가 판단하나", "### D1 누가 판단하나", "### D0. 누가 판단하나", "#### D1. 누가 판단하나"])("fails the heading %j", (heading) => {
      const text = swap(GOOD, "### D1. 누가 판단하나", heading);

      expect(found(text)).toContain(`${lineNo(text, heading)}: the heading ${JSON.stringify(heading)} is not a card`);
    });

    it.each(["개발용 서버와 무엇이 다른가", "언제 통과하나", "동시에 실행하면", "확인할 수 없는 것은", "누가 하나?", "캐시는 언제", "왜"])("takes the question %j", (title) => {
      expect(messages(swap(GOOD, "누가 판단하나", title))).toEqual([]);
    });

    it.each(["사람이 판단한다", "산문은 세 종류만", "계획 파일 없음", "판단 주체"])("refuses the statement %j", (title) => {
      const text = swap(GOOD, "누가 판단하나", title);

      expect(found(text)).toEqual([`${lineNo(text, "### D1.")}: the heading "${title}" is not a question`]);
    });

    it("passes seven cards and fails the eighth", () => {
      const cards = [1, 2, 3, 4, 5, 6, 7, 8].map(cardOf);
      const eight = adrOf(...cards);

      expect(messages(adrOf(...cards.slice(0, 7)))).toEqual([]);
      expect(found(eight)).toEqual([`${lineNo(eight, "### D8.")}: 8 cards, over 7`]);
    });

    it.each([
      ["a gap", [1, 3], "card 2 is numbered D3"],
      ["a repeat", [1, 1], "card 2 is numbered D1"],
      ["another start", [2, 3], "card 1 is numbered D2"],
      ["another order", [2, 1], "card 1 is numbered D2"],
    ])("fails card numbers with %s", (_name, ids, problem) => {
      expect(found(adrOf(...ids.map(cardOf))).map((m) => m.replace(/^\d+: /, ""))).toEqual([problem]);
    });
  });

  describe("the lines of a card", () => {
    it.each([
      ["결정, 이유 and 예", ["- 결정: 한다.", "- 이유: 맞다.", "- 예: 했다."]],
      ["제외 for the reason", ["- 결정: 한다.", "- 예: 했다.", "- 제외: 안 하기. 느리다."]],
      ["a 이유 column for the reason, the rows for the example", ["| 무엇 | 결정 | 이유 |", "| --- | --- | --- |", "| 코드 | 새것 | 맞다 |"]],
      ["a table that opens the card for 결정", ["| 작업 | 조건 |", "| --- | --- |", "| 정리 | 같다 |", "", "- 이유: 맞다."]],
      ["a table after 결정 for the example", ["- 결정: 한다.", "- 이유: 맞다.", "", "| 작업 | 조건 |", "| --- | --- |", "| 정리 | 같다 |"]],
    ])("pass with %s", (_name, lines) => {
      expect(messages(oneCard(...lines))).toEqual([]);
    });

    it.each([
      ["no 결정", ["- 이유: 맞다.", "- 예: 했다."], ["8: D1 does not open with its answer"]],
      ["a table below 이유 in place of 결정", ["- 이유: 맞다.", "", "| 가 | 나 |", "| --- | --- |", "| 다 | 라 |"], ["8: D1 does not open with its answer"]],
      ["no 이유", ["- 결정: 한다.", "- 예: 했다."], ["8: D1 gives no reason"]],
      ["a table with no 이유 column", ["| 가 | 나 |", "| --- | --- |", "| 다 | 라 |"], ["8: D1 gives no reason"]],
      ["no 예", ["- 결정: 한다.", "- 이유: 맞다."], ["8: D1 gives no example"]],
      ["이유 above 결정", ["- 이유: 맞다.", "- 결정: 한다.", "- 예: 했다."], ["11: 결정 comes after 이유"]],
      ["한계 above 제외", ["- 결정: 한다.", "- 이유: 맞다.", "- 예: 했다.", "- 한계: 느리다.", "- 제외: 안 하기. 느리다."], ["14: 제외 comes after 한계"]],
    ])("fail with %s", (_name, lines, expected) => {
      expect(found(oneCard(...lines))).toEqual(expected);
    });

    it.each([
      ["a paragraph", "문단이다.", 'the card line "문단이다." is not a labelled line'],
      ["a continuation line", "  이어진다.", 'the card line "이어진다." is not a labelled line'],
      ["a bullet with no label", "- 그냥 쓴다.", 'the card line "- 그냥 쓴다." is not a labelled line'],
      ["a sub-bullet", "  - 세부다.", 'the sub-bullet "- 세부다."'],
      ["an unknown label", "- 배경: 있다.", "the card label 배경 is not allowed"],
      ["the old label 근거", "- 근거: 있다.", "the card label 근거 is not allowed"],
      ["the old label 기각", "- 기각: 있다.", "the card label 기각 is not allowed"],
      ["a label with no text", "- 한계:", "`- 한계:` has no text"],
      ["a details block", "<details>", 'the card line "<details>" is not a labelled line'],
      ["a code block", "```\n코드\n```", "a code block in a card"],
    ])("fail with %s", (_name, line, problem) => {
      expect(found(oneCard("- 결정: 한다.", "- 이유: 맞다.", "- 예: 했다.", line))).toEqual([`13: ${problem}`]);
    });
  });

  describe("the size of a card", () => {
    const full = ["- 결정: 한다.", "- 이유: 맞다.", "- 예: 했다.", "- 제외: 안 하기. 느리다.", "- 한계: 비싸다."];
    const table = (rows: number) => ["| 작업 | 이유 |", "| --- | --- |", ...Array.from({ length: rows }, (_, i) => `| 작업 ${i} | 맞다 |`)];

    it.each([0, 1, 2, 3, 4])("holds each label once: line %i repeated fails, on the second line", (index) => {
      const line = full[index]!;
      const label = line.slice(2, line.indexOf(":"));
      const text = oneCard(...full.slice(0, index + 1), line, ...full.slice(index + 1));

      expect(messages(oneCard(...full))).toEqual([]);
      expect(messages(text)).toEqual([
        `${FILE}:${11 + index}: a second \`- ${label}:\` in one card. Fix: split the question into two cards, or cut the detail; do not join the two lines into one`,
      ]);
    });

    it("counts a third line of a label too", () => {
      expect(found(oneCard("- 결정: 한다.", "- 결정: 또 한다.", "- 결정: 더 한다.", "- 이유: 맞다.", "- 예: 했다."))).toEqual([
        "11: a second `- 결정:` in one card",
        "12: a second `- 결정:` in one card",
      ]);
    });

    it("takes seven rows under a table header, and fails the eighth", () => {
      expect(messages(oneCard(...table(7)))).toEqual([]);
      expect(messages(oneCard(...table(8)))).toEqual([
        `${FILE}:10: a table with 8 rows, over 7. Fix: keep the cases that need a different answer and cut the rest; a list of values belongs in the code, and the ADR keeps the principle behind it`,
      ]);
    });

    it("counts each table of a card on its own", () => {
      expect(messages(oneCard(...table(7), "", ...table(7)))).toEqual([]);
    });
  });

  describe("bold and italic", () => {
    it.each([
      ["bold in a line", "사람이 판단한다", "**사람**이 판단한다", "*"],
      ["italic in a line", "사람이 판단한다", "_사람_이 판단한다", "_"],
      ["bold in a table", "모두 똑같다", "**모두** 똑같다", "*"],
      ["italic in a heading", "누가 판단하나", "*누가* 판단하나", "*"],
      ["bold in the title", "샘플을 정한다", "__샘플__을 정한다", "_"],
      ["a bold tag", "사람이 판단한다", "<b>사람</b>이 판단한다", "<b>"],
    ])("fail as %s", (_name, from, to, mark) => {
      const text = swap(GOOD, from, to);

      expect(found(text)).toEqual([`${lineNo(text, to)}: "${mark}" outside a code span marks bold or italic`]);
    });
  });

  describe("a pointer to a decision", () => {
    it.each([
      ["ADR 0011", "ADR 0011"],
      ["ADR 0019 D5", "ADR 0019 D5"],
      ["ADR 0012, D4", "ADR 0012, D4"],
      ["`ADR 0019`", "ADR 0019"],
      ["umbrella ADR 0004", "ADR 0004"],
      ["ADR-0011", "ADR-0011"],
      ["0011 D9", "0011 D9"],
      ["D2", "D2"],
      ["D2와 같은 까닭", "D2"],
    ])("fails as %j", (text, pointer) => {
      const adr = swap(GOOD, "메모리가 모자란다.", `메모리가 모자란다 (${text}).`);

      expect(found(adr)).toEqual([`${lineNo(adr, "메모리가")}: the pointer ${JSON.stringify(pointer)} to a decision`]);
    });

    it("fails in a card heading, a table and the flow", () => {
      const heading = swap(GOOD, "누가 판단하나", "D3은 누가 판단하나");
      const cell = swap(GOOD, "모두 똑같다", "D3과 같다");
      const flow = swap(GOOD, "* 시작", "ADR 0011");

      expect(found(heading)).toEqual([`${lineNo(heading, "### D1.")}: the pointer "D3" to a decision`]);
      expect(found(cell)).toEqual([`${lineNo(cell, "D3과")}: the pointer "D3" to a decision`]);
      expect(found(flow)).toEqual([`${lineNo(flow, "ADR 0011")}: the pointer "ADR 0011" to a decision`]);
    });

    it.each(["ADR 하나", "`D1` 정류장", "HD1 화질", "2026년 12월", "`### D<n>. <질문>`"])("is not %j", (text) => {
      expect(messages(swap(GOOD, "메모리가 모자란다.", `${text}이 있다.`))).toEqual([]);
    });
  });

  describe("links and paths", () => {
    it.each(["[이름](0019-x.md)", "![그림](a.png)", "<https://example.com>"])("fails the link %j", (link) => {
      const text = swap(GOOD, "메모리가 모자란다.", `${link}에 있다.`);

      expect(found(text)).toContain(`${lineNo(text, link)}: the markdown link ${JSON.stringify(link)}`);
    });

    it("reports a path on its line, with the fix", () => {
      const text = swap(GOOD, "메모리가 모자란다.", "`src/infra/config.ts`가 읽는다.");

      expect(messages(text)).toEqual([
        `${FILE}:${lineNo(text, "src/infra")}: the repository path "src/infra/config.ts". Fix: name what it holds (the module, class or constant) instead of where it lives`,
      ]);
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
  });

  describe("the template", () => {
    const template = swap(swap(GOOD, "# 0042.", "# NNNN."), "누가 판단하나", "<독자가 물을 질문>");

    it("passes with the placeholder number and a placeholder question", () => {
      expect(messages(template, ADR_TEMPLATE, true)).toEqual([]);
    });

    it("fails a template filed under a numbered name, and a numbered ADR that keeps NNNN", () => {
      expect(found(template, FILE)).toContain("1: the title number NNNN differs from the file name number 0042");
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
    ["docs/reference/0042-x.md", false],
  ])("treats %s as an ADR: %s", (file, expected) => {
    expect(isAdrFile(file)).toBe(expected);
  });
});

describe("the ADRs in docs/decisions", () => {
  const markdown = filesUnder(ADR_DIR).filter((f) => f.endsWith(".md"));
  const adrs = markdown.filter((f) => f !== ADR_TEMPLATE);
  const old = new Set(readAllowlist("adr-old-format"));
  const violationsOf = (file: string) => [...adrViolations(readSource(file), { file }), ...koreanViolations(readSource(file), file)];

  it.each(adrs.filter((f) => !old.has(f)))("%s follows the format", (file) => {
    expect(violationsOf(file)).toEqual([]);
  });

  it("are listed as old exactly while they break the format", () => {
    const broken = adrs.filter((file) => violationsOf(file).length > 0);

    expect(() => expectAllowlisted("adr-old-format", broken)).not.toThrow();
  });

  it("have the template follow the format", () => {
    expect(markdown).toContain(ADR_TEMPLATE);
    expect(adrViolations(readSource(ADR_TEMPLATE), { file: ADR_TEMPLATE, template: true })).toEqual([]);
  });
});
