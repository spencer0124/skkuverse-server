import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const cacheHome = fs.mkdtempSync(path.join(os.tmpdir(), "verify-report-"));

function loadReport(): { format(result: unknown): string } {
  const previous = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = cacheHome;
  let report: { format(result: unknown): string } | undefined;
  jest.isolateModules(() => {
    report = require("../../scripts/verify/report");
  });
  if (previous === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = previous;
  return report!;
}

const { differenceDigest } = require("../../scripts/verify/compare");

const difference = (route: string, at: string, before: unknown = 1, after: unknown = 2) => ({
  route,
  path: route,
  lang: "ko",
  moment: "holiday",
  at,
  kind: "changed",
  before,
  after,
});

const manyFields = Array.from({ length: 40 }, (_, i) => difference("journey/routes", `body.data.deep.field${i}.minutes`));
const differences = [...manyFields, difference("journey/routes", "status", 200, 500), difference("app/config", "header cache-control", "public", "no-store")];

const different = (accept?: { digest: string; reason: string }, extra: Record<string, unknown> = {}) => ({
  differences,
  accept,
  command: "npm run verify --",
  verdict: { outcome: "different", exitCode: 1, digest: differenceDigest(differences), ...extra },
});

afterAll(() => fs.rmSync(cacheHome, { recursive: true, force: true }));

describe("the report of a difference", () => {
  it("shows every route, however many fields another route changed", () => {
    const text = loadReport().format(different());

    expect(text).toContain("DIFFERENT: 2 routes, 42 fields, 42 values");
    expect(text).toContain("GET journey/routes");
    expect(text).toContain("GET app/config");
    expect(text).toContain('header cache-control: "public" -> "no-store" · holiday · ko');
    expect(text).toContain("more fields");
  });

  it("puts a route's status before the fields deep in its body", () => {
    const text = loadReport().format(different());

    expect(text.indexOf("status: 200 -> 500")).toBeLessThan(text.indexOf("body.data.deep"));
  });

  it("prints the command that accepts exactly what it shows", () => {
    const text = loadReport().format(different());

    expect(text).toContain(`npm run verify -- --accept ${differenceDigest(differences)} --reason`);
  });

  it("marks what an accepted run did not print, and accepts nothing", () => {
    const report = loadReport();
    const earlier = differences.slice(0, -1);
    const digest = differenceDigest(earlier);
    report.format({ differences: earlier, command: "npm run verify --", verdict: { outcome: "different", exitCode: 1, digest } });

    const text = report.format(different({ digest, reason: "known" }));

    expect(text).toContain("NEW header cache-control");
    expect(text).not.toContain("NEW status");
    expect(text).toContain("nothing is accepted");
  });

  it("says why it passed once accepted", () => {
    const text = loadReport().format(different(undefined, { exitCode: 0, accepted: "stops carry a roof" }));

    expect(text).toContain("Passed as intended: stops carry a roof");
    expect(text).not.toContain("--accept");
  });
});
