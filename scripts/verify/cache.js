// The folder all checkouts of this repository share, outside it: data copies, builds and answers of older commits.
// Everything in it can be deleted; the next run makes it again. It holds copied data, so only its owner reads it.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "skkuverse-verify");
const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_DAYS = 3;
const KEPT_BUILDS = 3;

const at = (...parts) => path.join(ROOT, ...parts);

const layout = {
  root: ROOT,
  lock: at("lock"),
  holder: at("holder.json"),
  copies: at("copies"),
  builds: at("builds"),
  answers: at("answers"),
  reports: at("reports"),
  runs: at("runs"),
};

function ensureRoot() {
  fs.mkdirSync(ROOT, { recursive: true, mode: 0o700 });
  for (const dir of [layout.copies, layout.builds, layout.answers, layout.reports, layout.runs]) fs.mkdirSync(dir, { recursive: true });
}

const aside = (target) => `${target}.tmp-${process.pid}`;

function writeWhole(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(aside(file), text);
  fs.renameSync(aside(file), file);
}

/** A folder appears under its name only once `make` has filled it. */
async function makeWhole(dir, make) {
  fs.rmSync(aside(dir), { recursive: true, force: true });
  fs.mkdirSync(aside(dir), { recursive: true });
  await make(aside(dir));
  fs.renameSync(aside(dir), dir);
}

function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined;
}

const entries = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).map((name) => path.join(dir, name)) : []);
const remove = (file) => fs.rmSync(file, { recursive: true, force: true });

// macOS, where the command runs, has no /proc; Linux, where CI runs these tests, has no lsof to count on.
function workingDirectoryOf(pid) {
  if (!fs.existsSync("/proc/self/cwd")) {
    const { stdout } = spawnSync("/usr/sbin/lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { encoding: "utf8" });
    return stdout.split("\n").find((line) => line.startsWith("n"))?.slice(1);
  }
  try {
    return fs.readlinkSync(`/proc/${pid}/cwd`);
  } catch {
    return undefined;
  }
}

// A recorded PID may belong to another program by now. A process of a run was started in that run's folder.
const isStartedIn = (pid, dir) => workingDirectoryOf(pid) === fs.realpathSync(dir);

// The processes of a run that just died are ending by themselves, so one may be gone by now.
function stopProcess(pid) {
  try {
    process.kill(pid, "SIGKILL");
    return true;
  } catch (err) {
    if (err.code === "ESRCH") return false;
    throw err;
  }
}

// A run that is still ending may write into its folder as it is removed. What is left is removed by a later run.
function removeLeftover(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch (err) {
    if (err.code !== "ENOTEMPTY") throw err;
  }
}

/** Stops what a run that died left behind. Only the holder of the lock may call it: then no other run is working. */
function sweepRuns() {
  const stopped = [];
  for (const dir of entries(layout.runs)) {
    const file = path.join(dir, "pids");
    const pids = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number) : [];
    stopped.push(...pids.filter((recorded) => isStartedIn(recorded, dir) && stopProcess(recorded)));
    removeLeftover(dir);
  }
  return stopped;
}

function newRun() {
  const dir = path.join(layout.runs, `${Date.now()}-${process.pid}`);
  fs.mkdirSync(dir, { recursive: true });
  return { dir, record: (pid) => fs.appendFileSync(path.join(dir, "pids"), `${pid}\n`), close: () => remove(dir) };
}

const age = (file) => Date.now() - fs.statSync(file).mtimeMs;
const newestFirst = (files) => files.sort((a, b) => age(a) - age(b));

/** Drops half-made folders, then what is old. The newest copy stays however old it is: it may be the only one. */
function prune() {
  for (const dir of [layout.copies, layout.builds, layout.reports, layout.answers]) {
    for (const file of entries(dir).filter((name) => name.includes(".tmp-"))) removeLeftover(file);
  }
  const old = (file) => age(file) > KEPT_DAYS * DAY_MS;
  for (const copy of newestFirst(entries(layout.copies)).slice(1).filter(old)) remove(copy);
  for (const build of newestFirst(entries(layout.builds)).filter((dir, index) => index >= KEPT_BUILDS || old(dir))) remove(build);
  for (const file of [...entries(layout.answers), ...entries(layout.reports)].filter(old)) remove(file);
}

module.exports = { layout, ensureRoot, writeWhole, makeWhole, readJson, sweepRuns, newRun, prune, entries };
