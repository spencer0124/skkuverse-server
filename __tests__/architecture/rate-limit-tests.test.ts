import ts from "typescript";
import { RATE_LIMIT_CLASSES } from "../../src/perimeter/perimeter.ports";
import { parseSource } from "../helpers/architecture/ast";
import { contractRunnersIn, implementationFolders } from "../helpers/architecture/perimeter-runners";
import { filesUnder, readSource } from "../helpers/architecture/tree";

const CONTRACT = "__tests__/helpers/perimeter/rate-limit-policy.contract.ts";

function calls(root: ts.Node): ts.CallExpression[] {
  const out: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) out.push(node);
    ts.forEachChild(node, visit);
  };
  visit(root);
  return out;
}

const isMethodCall = (call: ts.CallExpression, method: string): boolean => ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === method;

function enclosingClass(node: ts.Node): string | undefined {
  for (let at: ts.Node | undefined = node; at; at = at.parent) if (ts.isClassDeclaration(at)) return at.name?.text;
  return undefined;
}

export function handlerBindings(file: string, source: string): Array<{ middleware: string; limitClass: string }> {
  return calls(parseSource(file, source)).flatMap((call) => {
    const [arg] = call.arguments;
    const middleware = enclosingClass(call);
    if (!isMethodCall(call, "handlerFor") || !arg || !ts.isStringLiteralLike(arg) || middleware === undefined) return [];
    return [{ middleware, limitClass: arg.text }];
  });
}

export function appliedMiddlewares(file: string, source: string): string[] {
  return calls(parseSource(file, source))
    .filter((call) => isMethodCall(call, "apply"))
    .flatMap((call) => call.arguments.flatMap((arg) => (ts.isIdentifier(arg) ? [arg.text] : [])));
}

export function unboundClasses(classes: readonly string[], bindings: ReadonlyArray<{ middleware: string; limitClass: string }>, applied: readonly string[]): string[] {
  return classes.filter((limitClass) => !bindings.some((b) => b.limitClass === limitClass && applied.includes(b.middleware)));
}

export function drivesEveryClassTo429(file: string, source: string): boolean {
  return calls(parseSource(file, source)).some((call) => {
    const each = call.expression;
    if (!ts.isCallExpression(each) || !isMethodCall(each, "each")) return false;
    const [table] = each.arguments;
    const body = call.arguments[1];
    return !!table && ts.isIdentifier(table) && table.text === "RATE_LIMIT_CLASSES" && !!body && /\.toBe\(429\)/.test(body.getText());
  });
}

describe("ADR 0023 D7: rate-limit class rule applies as specified", () => {
  const MIDDLEWARE = `
export class NoticesRateLimitMiddleware {
  private readonly limiter = this.policy.handlerFor("notices");
  constructor(private readonly policy: RateLimitPolicy) {}
}
const unrelated = map.handlerFor(name);`;

  it("reads each middleware's literal class and the middlewares a module applies", () => {
    expect(handlerBindings("x.middleware.ts", MIDDLEWARE)).toEqual([{ middleware: "NoticesRateLimitMiddleware", limitClass: "notices" }]);
    expect(appliedMiddlewares("x.module.ts", "class M { configure(c) { c.apply(A, B).forRoutes('x'); c.apply(C).forRoutes('y'); } }")).toEqual(["A", "B", "C"]);
  });

  it("flags a class no middleware asks for, and one whose middleware no module applies", () => {
    const bindings = [
      { middleware: "GeneralRateLimitMiddleware", limitClass: "general" },
      { middleware: "ExtraRateLimitMiddleware", limitClass: "extra" },
    ];

    expect(unboundClasses(["general", "notices", "extra"], bindings, ["GeneralRateLimitMiddleware"])).toEqual(["notices", "extra"]);
  });

  it.each([
    ["drives every class to 429", 'it.each(RATE_LIMIT_CLASSES)("refuses %s", async (c) => { expect(refusal?.status).toBe(429); });', true],
    ["drives a subset", 'it.each(["general"])("refuses %s", async (c) => { expect(refusal?.status).toBe(429); });', false],
    ["iterates every class without a 429", 'it.each(RATE_LIMIT_CLASSES)("hands out %s", (c) => { expect(first).toBe(second); });', false],
  ])("reads a contract that %s", (_case, source, drives) => {
    expect(drivesEveryClassTo429("x.contract.ts", source)).toBe(drives);
  });
});

describe("ADR 0023 D7: rate-limit classes", () => {
  it("are each asked for by a limiter middleware that a module applies", () => {
    const middlewares = filesUnder("src/http").filter((f) => f.endsWith("-rate-limit.middleware.ts"));
    const bindings = middlewares.flatMap((f) => handlerBindings(f, readSource(f)));
    const applied = filesUnder("src")
      .filter((f) => f.endsWith(".module.ts"))
      .flatMap((f) => appliedMiddlewares(f, readSource(f)));

    expect(bindings.length).toBeGreaterThanOrEqual(RATE_LIMIT_CLASSES.length);
    expect(unboundClasses(RATE_LIMIT_CLASSES, bindings, applied)).toEqual([]);
  });

  it("are each driven to 429 by the contract every implementation set runs", () => {
    expect(drivesEveryClassTo429(CONTRACT, readSource(CONTRACT))).toBe(true);
    expect(implementationFolders().filter((folder) => contractRunnersIn(folder, "describeRateLimitPolicyContract").length === 0)).toEqual([]);
  });
});
