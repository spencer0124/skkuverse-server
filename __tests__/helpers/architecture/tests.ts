import ts from "typescript";
import { commentsOf } from "./comments";
import { filesUnder } from "./tree";

const TEST_NAMES = new Set(["it", "test", "fit", "xit", "xtest"]);
const SUITE_NAMES = new Set(["describe", "fdescribe", "xdescribe"]);
const MODIFIERS = new Set(["only", "skip", "todo", "concurrent", "failing"]);
const FOCUSED_ALIASES = new Set(["fit", "fdescribe"]);
const SKIPPED_ALIASES = new Set(["xit", "xtest", "xdescribe"]);

export interface TestCall {
  kind: "test" | "suite";
  callee: string;
  focused: boolean;
  skipped: boolean;
  title: string | null;
  line: number;
  body: ts.ArrowFunction | ts.FunctionExpression | null;
}

export interface ParsedTestFile {
  calls: TestCall[];
  expectCalls: number;
  source: ts.SourceFile;
}

export function testFiles(): string[] {
  const underTests = filesUnder("__tests__").filter(
    (f) =>
      f.endsWith(".test.ts") && !f.startsWith("__tests__/helpers/") && !f.startsWith("__tests__/architecture/fixtures/"),
  );
  const specs = filesUnder("src").filter((f) => f.endsWith(".spec.ts"));
  return [...underTests, ...specs].sort();
}

function calleeParts(expression: ts.Expression): string[] | null {
  if (ts.isIdentifier(expression)) return [expression.text];
  if (ts.isPropertyAccessExpression(expression)) {
    const base = calleeParts(expression.expression);
    return base ? [...base, expression.name.text] : null;
  }
  return null;
}

function isFunction(node: ts.Node | undefined): node is ts.ArrowFunction | ts.FunctionExpression {
  return !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

function toTestCall(call: ts.CallExpression, source: ts.SourceFile): TestCall | null {
  const eachCall = ts.isCallExpression(call.expression) ? call.expression : null;
  const parts = calleeParts(eachCall ? eachCall.expression : call.expression);
  if (!parts) return null;
  const [name, ...rest] = parts as [string, ...string[]];
  const isTest = TEST_NAMES.has(name);
  if (!isTest && !SUITE_NAMES.has(name)) return null;
  if (eachCall ? rest[rest.length - 1] !== "each" : rest.includes("each")) return null;
  const modifiers = eachCall ? rest.slice(0, -1) : rest;
  if (!modifiers.every((m) => MODIFIERS.has(m))) return null;

  const [titleArg, bodyArg] = call.arguments;
  return {
    kind: isTest ? "test" : "suite",
    callee: [...parts].join("."),
    focused: FOCUSED_ALIASES.has(name) || modifiers.includes("only"),
    skipped: SKIPPED_ALIASES.has(name) || modifiers.includes("skip") || modifiers.includes("todo"),
    title: titleArg && ts.isStringLiteralLike(titleArg) ? titleArg.text : null,
    line: source.getLineAndCharacterOfPosition(call.getStart(source)).line + 1,
    body: isTest && isFunction(bodyArg) ? bodyArg : null,
  };
}

export function parseTestFile(file: string, text: string): ParsedTestFile {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const calls: TestCall[] = [];
  let expectCalls = 0;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && node.expression.text === "expect") expectCalls++;
      const call = toTestCall(node, source);
      if (call) calls.push(call);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { calls, expectCalls, source };
}

export function bodyAsserts(body: ts.Node): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const parts = calleeParts(node.expression);
      if (parts && /^(expect|assert)/.test(parts[0]!)) found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return found;
}

const MARKER = /^\/\/ (Arrange|Act|Assert|Act & Assert)$/;

export function aaaMarkers(file: string, text: string, body: ts.Node, source: ts.SourceFile): string[] {
  const first = source.getLineAndCharacterOfPosition(body.getStart(source)).line + 1;
  const last = source.getLineAndCharacterOfPosition(body.getEnd()).line + 1;
  return commentsOf(file, text)
    .filter((c) => c.kind === "line" && c.ownLine && c.line > first && c.line <= last)
    .map((c) => c.raw.trim().match(MARKER)?.[1])
    .filter((m): m is string => !!m);
}

export function aaaInOrder(markers: readonly string[]): boolean {
  return /^(Arrange,)?((Act,)?Assert|Act & Assert)$/.test(markers.join(","));
}
