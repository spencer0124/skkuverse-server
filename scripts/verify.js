#!/usr/bin/env node
/**
 * `npm run verify`: does the server in this checkout answer every GET request as the server it came from did?
 * Both answer on the same copied data at the same fixed instants. Exit 0 same, 1 different, 2 invalid.
 * .claude/skills/verify-server/SKILL.md says when to run it and how to read it.
 *
 * One run at a time on a machine: each waits for /usr/bin/lockf on a file in the shared cache folder.
 */
const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { parseArgs } = require("./verify/args");
const cache = require("./verify/cache");

const LOCKF = "/usr/bin/lockf";
const HELD = 75;

function waitingFor() {
  const holder = cache.readJson(cache.layout.holder);
  return holder === undefined ? "another run" : `the run in ${holder.checkout} (pid ${holder.pid}, since ${holder.since})`;
}

function main(argv) {
  parseArgs(argv);
  if (process.platform !== "darwin" || !fs.existsSync(LOCKF)) {
    throw new Error(`this command runs on macOS only: it uses ${LOCKF} so that one run goes at a time, and this machine has none`);
  }
  cache.ensureRoot();
  if (spawnSync(LOCKF, ["-k", "-s", "-t", "0", cache.layout.lock, "/usr/bin/true"]).status === HELD) {
    process.stdout.write(`waiting for ${waitingFor()} to finish...\n`);
  }
  const args = ["-k", cache.layout.lock, process.execPath, path.join(__dirname, "verify/run.js"), ...argv];
  const run = spawn(LOCKF, args, { stdio: "inherit", env: { ...process.env, VERIFY_LAUNCHER_PID: String(process.pid) } });
  run.on("exit", (code) => process.exit(code === 0 || code === 1 ? code : 2));
}

try {
  main(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`verify: ${err.message}\n`);
  process.exit(2);
}
