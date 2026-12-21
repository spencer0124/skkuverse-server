import fs from "fs";
import os from "os";
import path from "path";
import { EXEMPTIONS_DIR, readExemptions, readSizeCapExemptions, reasonProblem } from "../helpers/architecture/exemptions";
import {
  LIST_DIRS,
  baseCommit,
  growthViolations,
  listChanges,
  listCommits,
  listEntries,
  listReaders,
  missingBaseProblem,
  type ListCommit,
  type ListGate,
} from "../helpers/architecture/lists";
import { ROOT } from "../helpers/architecture/ratchet";
import { filesUnder, readSource } from "../helpers/architecture/tree";

const ruleSources = (): Map<string, string> =>
  new Map(
    [...filesUnder("__tests__/architecture"), ...filesUnder("__tests__/helpers/architecture"), "eslint.config.js"]
      .filter((f) => f.endsWith(".ts") || f === "eslint.config.js")
      .map((f) => [f, readSource(f)]),
  );
const REASON = "pure delegation: forwards each call to `XRepository` unchanged, as building.service.ts does";

describe("exemption reasons", () => {
  it.each([
    ["a short reason", "delegation"],
    ["too few words", "delegation-to-the-repository-and-the-mapper-only"],
    ["one word repeated", "x x x x x x x x x x x x x x x x x x x x x x x x"],
    ["eleven words that name nothing", "one two three four five six seven eight nine ten eleven"],
    ["filler that names nothing to open", "this service is exempt because it is simple enough and has no logic worth testing"],
    ["not a string", true],
  ])("refuses %s", (_case, reason) => {
    expect(reasonProblem(reason)).toBeDefined();
  });

  it.each([
    ["a file it names", REASON],
  ])("accepts a reason that names %s", (_case, reason) => {
    expect(reasonProblem(reason)).toBeUndefined();
  });

  describe("an exemption file", () => {
    let dir: string;
    const write = (name: string, text: string): void => fs.writeFileSync(path.join(dir, `${name}.json`), text);

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "exemptions-"));
    });

    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it("refuses a key written twice, which JSON.parse would merge", () => {
      write("rule", `{ "src/a.ts": ${JSON.stringify(REASON)}, "src/a.ts": ${JSON.stringify(`${REASON} again`)} }`);

      expect(() => readExemptions("rule", dir)).toThrow(/src\/a\.ts twice/);
    });

    it("refuses one reason pasted on two entries", () => {
      write("rule", JSON.stringify({ "src/a.ts": REASON, "src/b.ts": REASON }));

      expect(() => readExemptions("rule", dir)).toThrow(/repeats the reason/);
    });

    it("reads a size cap as { max, reason } and refuses any other shape", () => {
      write("size-caps", JSON.stringify({ "src/a.rules.ts": { max: 120, reason: `no domain seam yet; ${REASON}` } }));

      const caps = readSizeCapExemptions(dir);

      expect(caps.get("src/a.rules.ts")?.max).toBe(120);
      write("size-caps", JSON.stringify({ "src/a.rules.ts": { max: "120", reason: REASON } }));
      expect(() => readSizeCapExemptions(dir)).toThrow(/must be \{ "max"/);
      write("size-caps", JSON.stringify({ "src/a.rules.ts": { max: 120, reason: REASON, extra: 1 } }));
      expect(() => readSizeCapExemptions(dir)).toThrow(/must be \{ "max"/);
      write("size-caps", JSON.stringify({ "src/a.rules.ts": { max: 120, reason: "short" } }));
      expect(() => readSizeCapExemptions(dir)).toThrow(/reason/);
    });
  });
});

describe("list growth rule applies as specified", () => {
  const allowlist = "__tests__/architecture/allowlists/rule.json";
  const ratchet = "__tests__/architecture/ratchets/rule.json";
  const exemption = "__tests__/architecture/exemptions/size-caps.json";
  const otherExemption = "__tests__/architecture/exemptions/service-specs.json";
  const reader = "__tests__/helpers/architecture/rule-reader.ts";
  const gate: ListGate = { readers: () => [reader] };
  const commit = (hash: string, debt: string[], changed: string[], lists: ListCommit["lists"]): ListCommit => ({ hash, debt, changed, lists });
  const cap = (max: number): string => JSON.stringify({ "src/a.rules.ts": { max, reason: `no domain seam; ${REASON}` } });

  it("passes a list that shrank, stayed or kept its entries", () => {
    const changes = [
      { file: allowlist, before: '["a", "b"]', after: '["a"]' },
      { file: ratchet, before: '["a"]', after: '["a"]' },
      { file: otherExemption, before: JSON.stringify({ a: REASON }), after: "{}" },
    ];

    expect(growthViolations(changes, [], gate)).toEqual([]);
  });

  it("refuses an allowlist or ratchet entry, a new file's included, unless the commit that adds it records it", () => {
    const changes = [
      { file: allowlist, before: '["a"]', after: '["a", "b"]' },
      { file: ratchet, before: undefined, after: '["c"]' },
    ];
    const listOnly = commit("1111111111", [allowlist, ratchet], [allowlist, ratchet], [
      { file: allowlist, before: '["a"]', after: '["a", "b"]' },
      { file: ratchet, before: undefined, after: '["c"]' },
    ]);
    const ruleCommit = commit("2222222222", [allowlist], [allowlist, reader], [{ file: allowlist, before: '["a"]', after: '["a", "b"]' }]);

    const refused = growthViolations(changes, [listOnly], gate);
    const recorded = growthViolations(changes.slice(0, 1), [ruleCommit], gate);

    expect(refused.map((v) => v.split(" (")[0])).toEqual([`${allowlist}: b`, `${ratchet}: c`]);
    expect(recorded).toEqual([]);
  });

  it.each([
    ["a trailer with a change to a helper that does not read the list", ["__tests__/helpers/architecture/tree.ts"]],
    ["a trailer with a new empty rule file", ["__tests__/helpers/architecture/zz-empty.ts"]],
    ["a trailer with eslint.config.js when the list is not ESLint's", ["eslint.config.js"]],
  ])("refuses %s", (_case, ruleFiles) => {
    const change = { file: allowlist, before: "[]", after: '["b"]' };
    const debt = commit("3333333333", [allowlist], [allowlist, ...ruleFiles], [change]);

    expect(growthViolations([change], [debt], gate)).toHaveLength(1);
  });

  it("credits a debt commit only with the entries it added itself", () => {
    const debt = commit("4444444444", [allowlist], [allowlist, reader], [{ file: allowlist, before: "[]", after: '["a"]' }]);
    const later = commit("5555555555", [], [allowlist], [{ file: allowlist, before: '["a"]', after: '["a", "b", "c", "d"]' }]);
    const change = { file: allowlist, before: "[]", after: '["a", "b", "c", "d"]' };

    const violations = growthViolations([change], [debt, later], gate);

    expect(violations.map((v) => v.split(" (")[0])).toEqual([`${allowlist}: b`, `${allowlist}: c`, `${allowlist}: d`]);
  });

  it("refuses an entry no commit of its own added, as a merge would", () => {
    const change = { file: allowlist, before: "[]", after: '["a"]' };

    const violations = growthViolations([change], [commit("6666666666", [allowlist], [reader], [])], gate);

    expect(violations).toEqual([expect.stringContaining("no commit of its own added it")]);
  });

  it("refuses a size cap's max raised without the trailer, and passes one raised with it or lowered", () => {
    const change = { file: exemption, before: cap(120), after: cap(130) };
    const bare = commit("7777777777", [], [exemption], [change]);
    const recorded = commit("8888888888", [exemption], [exemption], [change]);
    const lowered = { file: exemption, before: cap(130), after: cap(120) };

    expect(growthViolations([change], [bare], gate)).toEqual([expect.stringContaining("src/a.rules.ts max raised")]);
    expect(growthViolations([change], [recorded], gate)).toEqual([]);
    expect(growthViolations([lowered], [], gate)).toEqual([]);
  });

  it("refuses a role cap raised without the trailer, and passes one raised with it, lowered or removed", () => {
    const roleCaps = "__tests__/architecture/caps/role-max-lines.json";
    const change = { file: roleCaps, before: '{ "filter": 68, "error": 18 }', after: '{ "filter": 83, "error": 18 }' };
    const bare = commit("9999999999", [], [roleCaps], [change]);
    const recorded = commit("aaaaaaaaaa", [roleCaps], [roleCaps], [change]);
    const reshaped = { file: roleCaps, before: '{ "filter": 83, "error": 18 }', after: '{ "error": 12 }' };

    expect(growthViolations([change], [bare], gate)).toEqual([expect.stringContaining(`${roleCaps}: filter max raised`)]);
    expect(growthViolations([change], [recorded], gate)).toEqual([]);
    expect(growthViolations([reshaped], [], gate)).toEqual([]);
  });

  it("refuses a role cap key added without the trailer, and passes one added with it", () => {
    const roleCaps = "__tests__/architecture/caps/role-max-lines.json";
    const change = { file: roleCaps, before: '{ "error": 18 }', after: '{ "error": 18, "pipe": 31 }' };
    const bare = commit("bbbbbbbbbb", [], [roleCaps], [change]);
    const recorded = commit("cccccccccc", [roleCaps], [roleCaps], [change]);

    expect(growthViolations([change], [bare], gate)).toEqual([expect.stringContaining(`${roleCaps}: pipe max raised`)]);
    expect(growthViolations([change], [recorded], gate)).toEqual([]);
  });

  it("passes a new exemption entry, whose reason the exemption reader checks", () => {
    const added = { file: otherExemption, before: "{}", after: JSON.stringify({ a: REASON }) };
    const newFile = { file: "__tests__/architecture/exemptions/rule.json", before: undefined, after: JSON.stringify({ a: REASON }) };

    expect(growthViolations([added, newFile], [], gate)).toEqual([]);
  });

  it("finds the rule files that read a list by its name or its path", () => {
    const sources = new Map([
      ["__tests__/architecture/test-hygiene.test.ts", 'expectAllowlisted("test-assertions", found);'],
      ["eslint.config.js", 'require("./__tests__/architecture/exemptions/size-caps.json");'],
      ["__tests__/helpers/architecture/tree.ts", "export const ROOT = 1;"],
      ["__tests__/architecture/list-growth.test.ts", '"test-assertions"'],
    ]);

    expect(listReaders("__tests__/architecture/allowlists/test-assertions.json", sources)).toEqual(["__tests__/architecture/test-hygiene.test.ts"]);
    expect(listReaders("__tests__/architecture/exemptions/size-caps.json", sources)).toEqual(["eslint.config.js"]);
  });

  it("fails on a base that is missing when it was set or in CI, and names the cause", () => {
    expect(missingBaseProblem({ ARCHITECTURE_BASE: "0000000000000000000000000000000000000000" })).toBe(
      "ARCHITECTURE_BASE=0000000000000000000000000000000000000000 is not in this checkout (new branch or rewritten history?)",
    );
    expect(missingBaseProblem({ CI: "true", GITHUB_BASE_REF: "dev" })).toMatch(/origin\/dev in the checkout/);
    expect(missingBaseProblem({})).toBeUndefined();
  });

  it("reads an array's strings and an object's keys", () => {
    expect(listEntries('["a", "b"]')).toEqual(["a", "b"]);
    expect(listEntries('{ "a": 1, "b": { "max": 2 } }')).toEqual(["a", "b"]);
    expect(listEntries(undefined)).toEqual([]);
  });
});

describe("allowlists, ratchets and exemptions", () => {
  it("gain no entry their kind may not gain, against the base branch", () => {
    const base = baseCommit();
    const problem = base === undefined ? missingBaseProblem() : undefined;
    if (problem !== undefined) throw new Error(problem);
    const sources = ruleSources();
    const gate: ListGate = { readers: (file) => listReaders(file, sources) };

    const violations = base === undefined ? [] : growthViolations(listChanges(base), listCommits(base), gate);

    expect(violations).toEqual([]);
  });

  it("are each read by a rule", () => {
    const sources = ruleSources();

    const stray = LIST_DIRS.flatMap((dir) =>
      filesUnder(`__tests__/architecture/${dir}`)
        .filter((f) => f.endsWith(".json"))
        .flatMap((f) => (listReaders(f, sources).length > 0 ? [] : [`${f}: no architecture test reads it`])),
    );

    expect(stray).toEqual([]);
  });

  it("never share one reason between two exemptions", () => {
    const files = fs.readdirSync(EXEMPTIONS_DIR).filter((f) => f.endsWith(".json"));

    const reasons = files.flatMap((f) => {
      const text = fs.readFileSync(path.join(EXEMPTIONS_DIR, f), "utf8");
      const parsed = JSON.parse(text) as Record<string, unknown>;
      return Object.entries(parsed).map(([key, value]) => {
        const reason = typeof value === "string" ? value : (value as { reason?: string }).reason ?? "";
        return [`${f}: ${key}`, reason.trim().toLowerCase().replace(/\s+/g, " ")] as const;
      });
    });
    const shared = reasons.filter(([, r], i) => reasons.findIndex(([, other]) => other === r) !== i).map(([where]) => where);

    expect(shared).toEqual([]);
    expect(path.relative(ROOT, EXEMPTIONS_DIR)).toBe("__tests__/architecture/exemptions");
  });
});
