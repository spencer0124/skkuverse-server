#!/usr/bin/env node
/**
 * Usage:
 *   npm run contracts:export               # rewrite contracts/produced/ from src/**\/*.wire.ts
 *   npm run contracts:export -- --check    # exit 1 if contracts/produced/ is stale (npm test runs the same check)
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const WIRE_EXPORT_JEST_FILE = "__tests__/contracts/wire-export.test.ts";

function parseArgs(argv) {
  const args = { check: false };
  for (const arg of argv) {
    if (arg === "--check") args.check = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(path.join(ROOT, WIRE_EXPORT_JEST_FILE))) {
    throw new Error(`${WIRE_EXPORT_JEST_FILE} is missing; it computes and compares the artifacts`);
  }

  const env = { ...process.env };
  delete env.CONTRACTS_WRITE;
  if (!args.check) env.CONTRACTS_WRITE = "1";
  // Jest loads the ESM-only NestJS packages only under this flag, as the npm test script sets it.
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --experimental-vm-modules`.trim();

  const result = spawnSync(
    process.execPath,
    [require.resolve("jest/bin/jest"), "--coverage=false", "--runTestsByPath", WIRE_EXPORT_JEST_FILE],
    { cwd: ROOT, env, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

try {
  main();
} catch (err) {
  console.error(`export-contracts: ${err.message}`);
  process.exitCode = 1;
}
