import { commentLines, commentsOf, numberedKeys } from "../helpers/architecture/comments";
import { filesUnder, readSource } from "../helpers/architecture/tree";
import { parseTestFile, testFiles } from "../helpers/architecture/tests";

const DECISION_IDS: readonly RegExp[] = [
  /\bADR[\s-]?\d{1,4}\b/i,
  /\b\d{4}\s+D\d{1,2}\b/,
  /^\W*D\d{1,2}\s*[:,]/,
  /\bdecisions\/\d{4}-/,
];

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
