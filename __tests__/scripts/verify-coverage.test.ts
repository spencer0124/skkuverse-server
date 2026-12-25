import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";

const { changedLines, linesNotRun } = require("../../scripts/verify/coverage");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "verify-coverage-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function write(dir: string, file: string, lines: string[]): void {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), `${lines.join("\n")}\n`);
}

type Fixture = [code: string, mark?: "not run"][];

const SHELF: Fixture = [
  ['import { join } from "node:path";'],
  ["// a comment"],
  ["type Unit = { a: string };"],
  ["export function called(x: number): number {"],
  ["  if (x > 0) return 1;"],
  ["  // a comment in a function"],
  ["  return 2;", "not run"],
  ["}"],
  ["export function uncalled(a: string): Unit {", "not run"],
  ["  const unit: Unit = {", "not run"],
  ["    a,", "not run"],
  ["  };"],
  ["  return unit;", "not run"],
  ["}"],
  ["export const arrow = (y: number) => y + 1;", "not run"],
  ["export class Shelf {"],
  ["  constructor(private readonly dir: string) {}"],
  ["  @mark"],
  ['  list(q: string = "d") {', "not run"],
  ["    return join(q, this.dir);", "not run"],
  ["  }"],
  ["}"],
  ["function mark(..._parts: unknown[]) {}"],
  ["export function guard(x: number) {"],
  ["  if (x < 0) {"],
  ['    throw new Error("negative");', "not run"],
  ["  }"],
  ["  return x;"],
  ["}"],
  ["called(1);"],
  ['new Shelf("x");'],
  ["guard(1);"],
];

const IDLE: Fixture = [
  ['import { join } from "node:path";'],
  ["export interface Idle { a: string }"],
  ["export function idle(dir: string) {", "not run"],
  ["  return join(dir);", "not run"],
  ["}"],
];

const codeOf = (fixture: Fixture) => fixture.map(([code]) => code);
const everyLine = (fixture: Fixture) => fixture.map((_, index) => index + 1);
const markedLines = (fixture: Fixture) => everyLine(fixture).filter((line) => fixture[line - 1]![1] === "not run");

/** A build of the two files, and the coverage of a process that loads only the first. */
function runShelf(): { buildDir: string; coverageDir: string } {
  const buildDir = path.join(root, "build");
  const coverageDir = path.join(root, "coverage");
  for (const [file, lines] of Object.entries({ "src/shelf.ts": codeOf(SHELF), "src/idle.ts": codeOf(IDLE) })) {
    write(buildDir, file, lines);
    const { outputText, sourceMapText } = ts.transpileModule(`${lines.join("\n")}\n`, {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        sourceMap: true,
        removeComments: true,
        experimentalDecorators: true,
      },
    });
    const output = path.join("dist", file.replace(/\.ts$/, ".js"));
    write(buildDir, output, [outputText]);
    write(buildDir, `${output}.map`, [sourceMapText!]);
  }
  execFileSync(process.execPath, [path.join(buildDir, "dist/src/shelf.js")], { env: { NODE_V8_COVERAGE: coverageDir } });
  return { buildDir, coverageDir };
}

describe("linesNotRun", () => {
  let build: { buildDir: string; coverageDir: string };

  beforeAll(() => {
    build = runShelf();
  });

  it("names each changed line that holds code no run reached, and no comment, type or import", () => {
    const changed = new Map([["src/shelf.ts", everyLine(SHELF)]]);

    const { notRun } = linesNotRun({ ...build, changed });

    expect(notRun).toEqual([{ file: "src/shelf.ts", lines: markedLines(SHELF) }]);
  });

  it("names the code of a module that was never loaded", () => {
    const changed = new Map([["src/idle.ts", everyLine(IDLE)]]);

    expect(linesNotRun({ ...build, changed }).notRun).toEqual([{ file: "src/idle.ts", lines: markedLines(IDLE) }]);
  });

  it("looks only at the changed lines, and counts the ones that hold code", () => {
    const changed = new Map([["src/shelf.ts", [1, 2, 5, 7]]]);

    expect(linesNotRun({ ...build, changed })).toEqual({ checked: 2, notRun: [{ file: "src/shelf.ts", lines: [7] }] });
  });

  it("takes a line that any of several runs reached as run", () => {
    const other = path.join(root, "coverage-both");
    const script = `const shelf = require(${JSON.stringify(path.join(build.buildDir, "dist/src/shelf.js"))}); shelf.uncalled("a");`;
    fs.cpSync(build.coverageDir, other, { recursive: true });
    execFileSync(process.execPath, ["-e", script], { env: { NODE_V8_COVERAGE: other } });
    const changed = new Map([["src/shelf.ts", [7, 13]]]);

    expect(linesNotRun({ buildDir: build.buildDir, coverageDir: other, changed }).notRun).toEqual([{ file: "src/shelf.ts", lines: [7] }]);
  });

  it("refuses to answer when no coverage was written", () => {
    const changed = new Map([["src/shelf.ts", [7]]]);

    expect(() => linesNotRun({ buildDir: build.buildDir, coverageDir: path.join(root, "none"), changed })).toThrow(/coverage/);
  });
});

describe("changedLines", () => {
  const repo = path.join(root, "repo");
  const isolatedEnv = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, "-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args], { encoding: "utf8", env: isolatedEnv }).trim();

  it("gives the lines of src/ that are new or changed, and the line after a removed one", () => {
    const lines = ["const a = 1;", "const b = 2;", "const c = 3;", "const d = 4;", "const e = 5;"];
    write(repo, "src/changed.ts", lines);
    write(repo, "src/old-name.ts", lines);
    write(repo, "src/same.ts", lines);
    write(repo, "src/data.json", ["{}"]);
    write(repo, "src/changed.spec.ts", lines);
    write(repo, "other/changed.ts", lines);
    git("init", "-q");
    git("add", "-A");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    write(repo, "src/changed.ts", ["const a = 1;", "const b = 20;", "const c = 3;", "const e = 5;", "const f = 6;"]);
    git("mv", "src/old-name.ts", "src/new-name.ts");
    write(repo, "src/new-name.ts", [...lines, "const f = 6;"]);
    write(repo, "src/untracked.ts", ["const x = 1;", "const y = 2;"]);
    write(repo, "src/data.json", ['{ "a": 1 }']);
    write(repo, "src/changed.spec.ts", [...lines, "const f = 6;"]);
    write(repo, "other/changed.ts", [...lines, "const f = 6;"]);

    expect(Object.fromEntries(changedLines(repo, base))).toEqual({
      "src/changed.ts": [2, 4, 5],
      "src/new-name.ts": [6],
      "src/untracked.ts": [1, 2],
    });
  });
});
