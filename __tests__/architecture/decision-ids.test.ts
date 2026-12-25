import { commentLines, commentsOf, numberedKeys, vendoredSources } from "../helpers/architecture/comments";
import { filesUnder, readSource } from "../helpers/architecture/tree";
import { parseTestFile, testFiles } from "../helpers/architecture/tests";

const DECISION_IDS: readonly RegExp[] = [
  /\bADR[\s-]?\d{1,4}\b/i,
  /\b\d{4}\s+D\d{1,2}\b/,
  /^\W*D\d{1,2}\s*[:,]/,
  /\bdecisions\/\d{4}-/,
];

const POINTERS: readonly RegExp[] = [
  /\bADRs?[\s#:_-]*\d{1,4}\b(?:,?\s*\(?D\d{1,2}\b)?/i,
  /\b\d{4},?\s+D\d{1,2}\b/,
  /\bdecisions?\s+(?:D\d{1,2}|0\d{3})\b/i,
  /\(D\d{1,2}(?:\s*,\s*D\d{1,2})*\)/,
  /^\W*D\d{1,2}\s*[:,]\s/,
  /\bdecisions\/\d{4}\b[\w.-]*/,
  /\b\d{4}-[a-z][a-z0-9-]*\.md\b/,
];

const DECISIONS = "docs/decisions/";
const NEEDS_SAMPLES = /^__tests__\/(?:helpers\/)?architecture\/(?:(?:adr-[^/]+|decision-ids\.test|kept-prose\.test|paths\.test)\.ts|allowlists\/adr-[^/]+\.json)$/;

const citesDecision = (text: string): boolean => DECISION_IDS.some((id) => id.test(text));

export function titleViolations(file: string, text: string): string[] {
  const { calls } = parseTestFile(file, text);
  return numberedKeys(
    file,
    calls.flatMap((c) => (c.titleSource !== null && citesDecision(c.titleSource) ? [c.titleSource] : [])),
  );
}

export function commentViolations(file: string, text: string): string[] {
  return commentsOf(file, text)
    .filter((comment) => commentLines(comment).some(citesDecision))
    .map((comment) => `${file}:${comment.line}`);
}

export function pointerViolations(file: string, text: string): string[] {
  return text.split(/\r?\n/).flatMap((line, i) => {
    const found = POINTERS.map((pointer) => pointer.exec(line)?.[0].trim()).find((match) => match !== undefined);
    return found === undefined ? [] : [`${file}:${i + 1}: "${found}" points at a decision; state the fact itself`];
  });
}

export function isChecked(file: string, vendored: ReadonlySet<string>): boolean {
  return !file.startsWith(DECISIONS) && !NEEDS_SAMPLES.test(file) && !vendored.has(file);
}

describe("decision pointer rule applies as specified", () => {
  it.each([
    ["Pollers write (ADR 0012, D3).", "ADR 0012, D3"],
    ["see ADR-0011", "ADR-0011"],
    ["- **Architecture: ADR 0010**", "ADR 0010"],
    ["ADRs 0010 and 0012", "ADRs 0010"],
    ["# adr #35 has the merge rules", "adr #35"],
    ["the test-first rule, 0011 D9", "0011 D9"],
    ["as decision D4 says", "decision D4"],
    ['"_about": "headed by its direction (D2, D3)"', "(D2, D3)"],
    ["# D9: the tiers", "# D9:"],
    ["[why](docs/decisions/0010-server-architecture.md)", "decisions/0010-server-architecture.md"],
    ["https://example.org/blob/dev/docs/decisions/0010", "decisions/0010"],
    ["why: 0013-runtime-data-in-mongodb.md", "0013-runtime-data-in-mongodb.md"],
  ])("refuses %j", (line, found) => {
    expect(pointerViolations("x.md", `first\n${line}`)).toEqual([`x.md:2: "${found}" points at a decision; state the fact itself`]);
  });

  it.each([
    ["then the decision records in `docs/decisions/`, then this file"],
    ["start from `docs/decisions/_template.md`"],
    ['"runId": "D1/2026-10-20/1329", "platformId": "DX-D1-4312"'],
    ["two lines (D1, K1), both directions"],
    ['{ id: "D2", start: { date: "2026-11-10" } }'],
    ['    "D1", "D2",'],
    ["owner decision 2026-10-25"],
  ])("passes %j", (line) => {
    expect(pointerViolations("x.md", line)).toEqual([]);
  });

  it.each([
    ["CLAUDE.md", true],
    ["src/bus/bus.rules.ts", true],
    ["contracts/produced/fixtures/x.x/a.json", true],
    ["docs/reference/miniapps-api.md", true],
    ["__tests__/architecture/naming.test.ts", true],
    ["contracts/consumed/x.schema.json", false],
    ["docs/decisions/0042-sample.md", false],
    ["__tests__/architecture/adr-format.test.ts", false],
    ["__tests__/helpers/architecture/adr-format.ts", false],
    ["__tests__/architecture/allowlists/adr-old-format.json", false],
    ["__tests__/architecture/allowlists/naming.json", true],
  ])("checks %s: %s", (file, expected) => {
    expect(isChecked(file, new Set(["contracts/consumed/x.schema.json"]))).toBe(expected);
  });
});

describe("every text file outside the decision records", () => {
  it("points at no decision: state the fact itself", () => {
    const vendored = vendoredSources();
    const texts = filesUnder(".")
      .filter((file) => isChecked(file, vendored))
      .map((file) => ({ file, text: readSource(file) }))
      .filter(({ text }) => !text.includes("\0"));

    expect(texts.length).toBeGreaterThan(0);
    expect(texts.flatMap(({ file, text }) => pointerViolations(file, text))).toEqual([]);
  });
});

describe("decision id rule applies as specified", () => {
  it.each([
    ['describe("ADR 0010 D5: config file rule", () => {});', ['x.spec.ts: "ADR 0010 D5: config file rule"']],
    ['it("ADR-0011 writes a test first", () => {});', ['x.spec.ts: "ADR-0011 writes a test first"']],
    ['it("adr 12 holds", () => {});', ['x.spec.ts: "adr 12 holds"']],
    ['test("0011 D9: fails first", () => {});', ['x.spec.ts: "0011 D9: fails first"']],
    ['it.each([[1]])("D4: reads %s", () => {});', ['x.spec.ts: "D4: reads %s"']],
    ["it(`ADR 0023 D8: ${name}`, () => {});", ["x.spec.ts: `ADR 0023 D8: ${name}`"]],
    ['it("see " + "docs/decisions/0006-x.md", () => {});', ['x.spec.ts: "see " + "docs/decisions/0006-x.md"']],
    ['it("D1: a", () => {}); it("D1: a", () => {});', ['x.spec.ts: "D1: a"', 'x.spec.ts: "D1: a" #2']],
  ])("refuses a title: %j", (text, expected) => {
    expect(titleViolations("x.spec.ts", text)).toEqual(expected);
  });

  it.each([
    ['describe("config file rule applies as specified", () => {});'],
    ['it("reads the address 0010 and the ID9 field", () => {});'],
    ['it("serves jeongja\'s entry as D1, 신분당선, color D4003B", () => {});'],
    ['it("keeps ADR text in the document it parses", () => { expect(parse("ADR 0010 D5")).toBe(1); });'],
    ['const doc = "- [ADR 0010](../decisions/0010-server-architecture.md)"; it("links", () => { expect(doc).toBe(doc); });'],
    ['it.each([["ADR 0019 D5"], ["[ADR 0019](0019-x.md)"]])("refuses %j", (line) => { expect(line).toBe(line); });'],
  ])("passes a title and the fixture strings around it: %j", (text) => {
    expect(titleViolations("x.spec.ts", text)).toEqual([]);
  });

  it.each([
    ["// ADR 0010 D5 says so\nconst a = 1;", ["x.spec.ts:1"]],
    ["const a = 1;\n// D9: the tiers", ["x.spec.ts:2"]],
    ["/**\n * Pinned by docs/decisions/0006-x.md.\n */\nconst a = 1;", ["x.spec.ts:1"]],
    ["const a = 1;\n// the tiers\n// ADR-0011", ["x.spec.ts:3"]],
  ])("refuses a comment: %j", (text, expected) => {
    expect(commentViolations("x.spec.ts", text)).toEqual(expected);
  });

  it("passes a comment-shaped string, a template and a comment that names a line D1", () => {
    const text = [
      'const a = "// ADR 0010 D5";',
      "const b = `",
      "// ADR 0010 D5",
      "`;",
      "// the Sinbundang line is D1, and its color is D4003B",
    ].join("\n");

    expect(commentViolations("x.spec.ts", text)).toEqual([]);
  });
});

describe("test titles and comments", () => {
  const tests = testFiles();

  it("cite no ADR or decision id in a title", () => {
    expect(tests.length).toBeGreaterThan(0);
    expect(tests.flatMap((f) => titleViolations(f, readSource(f)))).toEqual([]);
  });

  it("cite no ADR or decision id in a comment, in a test or a helper", () => {
    const files = [...new Set([...tests, ...filesUnder("__tests__").filter((f) => f.endsWith(".ts"))])];

    expect(files.length).toBeGreaterThan(tests.length);
    expect(files.flatMap((f) => commentViolations(f, readSource(f)))).toEqual([]);
  });
});
