import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listMissingRequired } from "../../src/infra/required-env";

const { nextCommand, parseArgs } = require("../../scripts/verify/args");
const { serverEnv } = require("../../scripts/verify/processes");

const cacheHome = fs.mkdtempSync(path.join(os.tmpdir(), "verify-cache-"));
const children: ChildProcess[] = [];

function sleeper(cwd: string): ChildProcess {
  const child = spawn("/bin/sleep", ["30"], { cwd, stdio: "ignore" });
  children.push(child);
  return child;
}

interface Cache {
  ensureRoot(): void;
  newRun(): { dir: string; record(pid: number): void };
  sweepRuns(): number[];
}

function loadCache(): Cache {
  const previous = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = cacheHome;
  let cache: Cache | undefined;
  jest.isolateModules(() => {
    cache = require("../../scripts/verify/cache");
  });
  if (previous === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = previous;
  return cache!;
}

afterAll(() => {
  for (const child of children) child.kill("SIGKILL");
  fs.rmSync(cacheHome, { recursive: true, force: true });
});

describe("sweeping what a dead run left", () => {
  it("stops the processes it recorded that run in its folder, and no other", async () => {
    const cache = loadCache();
    cache.ensureRoot();
    const run = cache.newRun();
    const own = sleeper(run.dir);
    const stranger = sleeper(cacheHome);
    run.record(own.pid!);
    run.record(stranger.pid!);
    const ownEnd = new Promise((resolve) => own.once("exit", (_code, signal) => resolve(signal)));

    const stopped = cache.sweepRuns();

    await expect(ownEnd).resolves.toBe("SIGKILL");
    expect(stopped).toEqual([own.pid]);
    expect(stranger.exitCode).toBeNull();
    expect(stranger.signalCode).toBeNull();
    expect(fs.existsSync(run.dir)).toBe(false);
  });

  it("goes on when a process of the dead run ends between the proof and the kill", () => {
    const cache = loadCache();
    cache.ensureRoot();
    const run = cache.newRun();
    const ending = sleeper(run.dir);
    run.record(ending.pid!);
    const kill = jest.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("kill ESRCH"), { code: "ESRCH" });
    });

    let stopped: number[];
    try {
      stopped = cache.sweepRuns();
    } finally {
      kill.mockRestore();
    }

    expect(stopped).toEqual([]);
    expect(fs.existsSync(run.dir)).toBe(false);
  });
});

describe("the comparison server's environment", () => {
  const dbNames = Object.fromEntries(
    ["BUILDING", "NOTICES", "EVENTMAP", "MEALS", "CONTENT", "MINIAPPS"].map((name) => [`MONGO_${name}_DB_NAME`, name.toLowerCase()]),
  );
  const env = serverEnv({ mongoUri: "mongodb://127.0.0.1:1/?directConnection=true", dbNames: { ...dbNames, MONGO_DB_NAME_BUS_CAMPUS: "campus" }, at: "2027-01-01T08:30:00+09:00" });

  it("has every value an api server requires, so a new required value is named before a run", () => {
    const missing = listMissingRequired(env).map((value) => value.env);

    expect(missing).toEqual([]);
  });

  it("points at this machine only and sends nothing out", () => {
    expect(env).toMatchObject({ HOST: "127.0.0.1", PUSH_DELIVERY: "suppressed", CACHE: "on", TZ: "Asia/Seoul", ROLE: "api" });
    expect(env.MONGO_URL).toBe("mongodb://127.0.0.1:1/?directConnection=true&monitorCommands=true");
  });
});

describe("the command line", () => {
  it("takes a base and an accept with its reason", () => {
    expect(parseArgs(["--base", "v1", "--accept", "abc", "--reason", "stops carry a roof"])).toEqual({
      command: "verify",
      base: "v1",
      accept: { digest: "abc", reason: "stops carry a roof" },
    });
  });

  it.each([
    ["an accept without a reason", ["--accept", "abc"]],
    ["a reason without an accept", ["--reason", "why"]],
    ["an empty reason", ["--accept", "abc", "--reason", "  "]],
    ["an unknown flag", ["--shape", "exact"]],
    ["a flag without its value", ["--base"]],
  ])("refuses %s", (_case, argv) => {
    expect(() => parseArgs(argv)).toThrow(/usage: npm run verify/);
  });

  it("repeats the base in the next command it prints", () => {
    expect(nextCommand({ base: "server/prod/x" })).toBe("npm run verify -- --base server/prod/x");
    expect(nextCommand({})).toBe("npm run verify --");
  });
});
