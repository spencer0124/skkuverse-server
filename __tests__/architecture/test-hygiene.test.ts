/**
 * The tests themselves stay honest (ADR 0011, D8): no focused,
 * skipped or todo test is ever committed, and every test body asserts
 * something.
 */
import { numberedKeys } from "../helpers/architecture/comments";
import { expectAllowlisted } from "../helpers/architecture/ratchet";
import { readSource } from "../helpers/architecture/tree";
import { bodyAsserts, parseTestFile, testFiles } from "../helpers/architecture/tests";

export function focusSkipViolations(file: string, text: string): string[] {
  const { calls } = parseTestFile(file, text);
  return numberedKeys(
    file,
    calls.filter((c) => c.focused || c.skipped).map((c) => c.callee),
  );
}

export function assertionViolations(file: string, text: string): string[] {
  const { calls } = parseTestFile(file, text);
  return numberedKeys(
    file,
    calls.filter((c) => c.body && !bodyAsserts(c.body)).map((c) => c.title ?? `(line ${c.line})`),
  );
}

describe("test hygiene rules apply as specified", () => {
  it.each([
    ['it.only("a", () => { expect(1).toBe(1); });', ["x.spec.ts: it.only"]],
    ['describe.skip("s", () => {});', ["x.spec.ts: describe.skip"]],
    ['it.todo("later");', ["x.spec.ts: it.todo"]],
    ['fit("a", () => {}); xdescribe("s", () => {});', ["x.spec.ts: fit", "x.spec.ts: xdescribe"]],
    ['it.skip.each([[1]])("a %s", () => {});', ["x.spec.ts: it.skip.each"]],
    ['it.each([[1]])("a %s", () => { expect(1).toBe(1); });', []],
    ['const s = "it.only(";', []],
  ])("focus/skip: %j → %j", (text, expected) => {
    // Act & Assert
    expect(focusSkipViolations("x.spec.ts", text)).toEqual(expected);
  });

  it.each([
    ['it("a", () => { const x = 1; });', ["x.spec.ts: a"]],
    ['it("a", () => { expect(1).toBe(1); });', []],
    ['it("a", async () => { await expect(p).rejects.toThrow(); });', []],
    ['it("a", () => { expectAllowlisted("r", []); });', []],
    ['it("a", () => { expect.assertions(1); });', []],
    ["it(`t ${x}`, () => {});", ["x.spec.ts: (line 1)"]],
  ])("assertions: %j → %j", (text, expected) => {
    // Act & Assert
    expect(assertionViolations("x.spec.ts", text)).toEqual(expected);
  });
});

describe("test hygiene", () => {
  const files = testFiles();

  it("commits no focused, skipped or todo test", () => {
    // Act & Assert
    expectAllowlisted("test-focus-skip", files.flatMap((f) => focusSkipViolations(f, readSource(f))));
  });

  it("asserts something in every test body", () => {
    // Act & Assert
    expectAllowlisted("test-assertions", files.flatMap((f) => assertionViolations(f, readSource(f))));
  });
});
