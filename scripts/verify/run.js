// The work of `npm run verify`, under the lock scripts/verify.js takes.
const crypto = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { buildCheckout, buildCommit, INPUTS, ROOT } = require("./build");
const cache = require("./cache");
const { collect } = require("./collect");
const { compareMoment, judge, LANGS } = require("./compare");
const { changedLines, linesNotRun } = require("./coverage");
const { copyData, describeNamespace, localName, namespacesOf } = require("./copy");
const { dayDataOf, momentsFor } = require("./moments");
const { startMongod, startServer } = require("./processes");
const { format } = require("./report");
const { REQUESTS } = require("./requests");
const { parseArgs, nextCommand } = require("./args");

const DAY_MS = 24 * 60 * 60 * 1000;
const PARENT_CHECK_MS = 500;
// The files that decide what a server is asked and what is kept of its answers.
const HARNESS = ["../compare-responses.js", "build.js", "collect.js", "compare.js", "preload.js", "processes.js", "requests.js", "run.js"];

const say = (text) => process.stdout.write(`${text}\n`);
const git = (...args) => execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8" }).trim();

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// If whoever started this run is killed, the lock may already be free, so this run must not go on. Its servers and
// database stop with it.
function stopWithParents() {
  const parent = process.ppid;
  const launcher = Number(process.env.VERIFY_LAUNCHER_PID);
  setInterval(() => {
    if (process.ppid === parent && (!launcher || isAlive(launcher))) return;
    process.stderr.write("verify: whoever started this run is gone, so it stops\nINVALID: nothing was compared.\n");
    process.exit(2);
  }, PARENT_CHECK_MS).unref();
}

function resolveBase(asked) {
  if (asked !== undefined) return { commit: git("rev-parse", "--verify", `${asked}^{commit}`), label: asked };
  return { commit: git("merge-base", "HEAD", "origin/dev"), label: "the merge base with origin/dev" };
}

const isUnchanged = (commit) =>
  spawnSync("git", ["-C", ROOT, "diff", "--quiet", commit, "--", ...INPUTS]).status === 0 && git("ls-files", "--others", "--exclude-standard", "--", ...INPUTS) === "";

function latestCopy() {
  const copies = cache
    .entries(cache.layout.copies)
    .map((dir) => ({ dir, id: path.basename(dir), ...cache.readJson(path.join(dir, "copy.json")) }))
    .filter((copy) => copy.copiedAt !== undefined);
  return copies.sort((a, b) => Date.parse(b.copiedAt) - Date.parse(a.copiedAt))[0];
}

const hoursOld = (copy) => Math.floor((Date.now() - Date.parse(copy.copiedAt)) / 3_600_000);

async function makeCopy(run) {
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  say("copying the data from the database in MONGO_URL (read only)...");
  await cache.makeWhole(path.join(cache.layout.copies, id), (dir) => copyData({ sourceUrl: process.env.MONGO_URL, env: process.env, dir, run }));
  return latestCopy();
}

async function ensureCopy(run) {
  const latest = latestCopy();
  if (latest !== undefined && Date.now() - Date.parse(latest.copiedAt) < DAY_MS) return latest;
  if (process.env.MONGO_URL) return makeCopy(run);
  if (latest === undefined) {
    throw new Error(
      "there is no data copy, and MONGO_URL is not set to make one. Set MONGO_URL to a connection string that can read the database (a read-only login is enough) and run `npm run verify:data`.",
    );
  }
  say(`note: the data copy is ${hoursOld(latest)} hours old; set MONGO_URL to copy it anew`);
  return latest;
}

function harnessHash() {
  const hash = crypto.createHash("sha256");
  for (const file of HARNESS) hash.update(fs.readFileSync(path.join(__dirname, file)));
  return hash.digest("hex").slice(0, 8);
}

/** One server start at one moment. In-process caches keep real time, so each moment gets its own. */
async function measure(context, { build, moment, plan, side, coverageDir }) {
  const { database, copy, run } = context;
  const server = await startServer({ build, mongoUri: database.uri, dbNames: copy.dbNames, at: moment.at, run, coverageDir });
  try {
    const answers = await collect(server.baseUrl, plan);
    const allowed = namespacesOf(copy);
    const outside = [...server.reads].filter((namespace) => !allowed.has(namespace));
    const failures = [
      ...server.failures,
      ...outside.map(
        (namespace) => `reads ${describeNamespace(namespace, copy.dbNames)}, which the data copy does not hold: add it to scripts/verify/copy.js and run \`npm run verify:data\``,
      ),
    ];
    return { ...answers, failures: failures.map((failure) => `${side} (${moment.name}): ${failure}`) };
  } finally {
    await server.stop();
  }
}

// The base answers each request twice before its answers are kept: what differs between two runs of the same code
// would later be read as the change.
async function baseAnswers(context, moment) {
  const file = path.join(cache.layout.answers, `${context.base.commit}-${context.copy.id}-${context.harness}-${Date.parse(moment.at)}.json`);
  const kept = cache.readJson(file);
  if (kept !== undefined) return { ...kept, failures: [] };
  const build = context.baseBuild;
  const first = await measure(context, { build, moment, side: "base" });
  const second = await measure(context, { build, moment, plan: first.plan, side: "base" });
  const { differences } = compareMoment({ moment: moment.name, plan: first.plan, base: first.records, current: second.records });
  const unstable = differences.slice(0, 3).map((d) => `the base answers differently on two runs (${moment.name}): /${d.path} ${d.at}`);
  const failures = [...first.failures, ...second.failures, ...unstable];
  if (failures.length === 0) cache.writeWhole(file, JSON.stringify({ plan: first.plan, records: first.records }));
  return { plan: first.plan, records: first.records, failures };
}

async function compareAll(context, moments) {
  const differences = [];
  const unchecked = [];
  const failures = [];
  const asked = new Set();
  let responses = 0;
  for (const moment of moments) {
    say(`  ${moment.name.padEnd(10)} ${moment.at}`);
    const base = await baseAnswers(context, moment);
    const current = await measure(context, { build: context.currentBuild, moment, plan: base.plan, side: "current code", coverageDir: context.coverageDir });
    const compared = compareMoment({ moment: moment.name, plan: base.plan, base: base.records, current: current.records });
    differences.push(...compared.differences);
    unchecked.push(...compared.unchecked);
    failures.push(...base.failures, ...current.failures);
    for (const { route } of base.plan) asked.add(route);
    responses += base.plan.length * LANGS.length;
  }
  if (!context.database.isRunning()) failures.push("the run's database stopped");
  const uncompared = REQUESTS.map(({ route }) => route).filter((route) => !asked.has(route));
  return {
    differences,
    unchecked,
    failures,
    uncompared,
    compared: { responses, routes: asked.size, moments: moments.length },
  };
}

async function openDatabase(copy, run) {
  const dbPath = path.join(run.dir, "db");
  fs.rmSync(dbPath, { recursive: true, force: true });
  execFileSync("/bin/cp", ["-c", "-R", path.join(copy.dir, "db"), dbPath]);
  return startMongod({ dbPath, run });
}

async function attempt(context) {
  fs.rmSync(context.coverageDir, { recursive: true, force: true });
  const database = await openDatabase(context.copy, context.run);
  try {
    const days = await dayDataOf((variable) => database.client.db(localName(context.copy.dbNames[variable])));
    const moments = momentsFor(context.copy.copiedAt, days);
    if (!moments.some(({ name }) => name === "no-shuttle")) say("note: the copy names no day without a shuttle, so that moment is skipped");
    const result = await compareAll({ ...context, database }, moments);
    return { ...result, verdict: judge(result, context.accept) };
  } catch (err) {
    return { verdict: { outcome: "invalid", exitCode: 2, reasons: [err.message] } };
  } finally {
    await database.stop();
  }
}

function coverageOf({ base, currentBuild, coverageDir }) {
  try {
    return linesNotRun({ changed: changedLines(ROOT, base.commit), buildDir: currentBuild, coverageDir });
  } catch (err) {
    return { unknown: err.message };
  }
}

async function verify(args, run) {
  const copy = await ensureCopy(run);
  const base = resolveBase(args.base);
  say(`verify: this checkout against ${base.commit.slice(0, 9)} (${base.label}), data copied ${copy.copiedAt}`);
  if (isUnchanged(base.commit)) say("note: the server code is the same as the base, so there is nothing to tell apart");
  say("building...");
  const baseBuild = await buildCommit(base.commit);
  const currentBuild = buildCheckout(path.join(run.dir, "current"));
  const coverageDir = path.join(run.dir, "coverage");
  const context = { copy, base, baseBuild, currentBuild, coverageDir, run, accept: args.accept, harness: harnessHash() };
  let result = await attempt(context);
  if (result.verdict.outcome === "invalid") {
    say(`invalid (${result.verdict.reasons[0].split("\n")[0]}); running once more...`);
    result = await attempt(context);
  }
  const coverage = result.verdict.outcome === "invalid" ? undefined : coverageOf(context);
  process.stdout.write(`\n${format({ ...result, coverage, accept: args.accept, command: nextCommand(args) })}`);
  return result.verdict.exitCode;
}

async function main(argv) {
  const args = parseArgs(argv);
  const started = Date.now();
  stopWithParents();
  const stopped = cache.sweepRuns();
  if (stopped.length > 0) say(`note: stopped what a dead run left behind (pid ${stopped.join(", ")})`);
  cache.prune();
  const run = cache.newRun();
  cache.writeWhole(cache.layout.holder, JSON.stringify({ pid: process.pid, checkout: ROOT, since: new Date().toISOString() }));
  try {
    if (args.command === "data") {
      const copy = await makeCopy(run);
      say(`copied: ${Object.values(copy.counts).reduce((sum, count) => sum + count, 0)} documents`);
      return 0;
    }
    return await verify(args, run);
  } finally {
    run.close();
    say(`(${Math.round((Date.now() - started) / 1000)} s)`);
  }
}

module.exports = { main };

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      process.stderr.write(`verify: ${err.message}\nINVALID: nothing was compared.\n`);
      process.exit(2);
    },
  );
}
