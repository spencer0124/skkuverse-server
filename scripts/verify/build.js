// Compiles a server from the files a build reads: a commit's into the shared cache, the checkout's into the run.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { layout, makeWhole } = require("./cache");

const ROOT = path.join(__dirname, "../..");
const INPUTS = ["package.json", "package-lock.json", "tsconfig.json", "tsconfig.build.json", "src", "scripts/copy-build-assets.js"];

const run = (command, args, options) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });

function compile(dir, flags = []) {
  try {
    run(path.join(dir, "node_modules/.bin/tsc"), ["-p", "tsconfig.build.json", ...flags], { cwd: dir });
    run(process.execPath, ["scripts/copy-build-assets.js"], { cwd: dir });
  } catch (err) {
    throw new Error(`the build failed:\n${err.stdout}${err.stderr}`, { cause: err });
  }
}

const read = (file) => fs.readFileSync(file, "utf8");

// The same lock file means the same dependencies, and a copy-on-write clone of them costs almost no disk.
function provideDependencies(dir) {
  if (read(path.join(dir, "package-lock.json")) === read(path.join(ROOT, "package-lock.json"))) {
    run("/bin/cp", ["-c", "-R", fs.realpathSync(path.join(ROOT, "node_modules")), path.join(dir, "node_modules")]);
    return;
  }
  run("npm", ["ci", "--no-audit", "--no-fund"], { cwd: dir });
}

/** The server of `commit`, built once and kept. */
async function buildCommit(commit) {
  const dir = path.join(layout.builds, commit);
  if (fs.existsSync(dir)) {
    const now = new Date();
    fs.utimesSync(dir, now, now);
    return dir;
  }
  await makeWhole(dir, async (tmp) => {
    const archive = execFileSync("git", ["-C", ROOT, "archive", commit, "--", ...INPUTS], { maxBuffer: 256 * 1024 * 1024 });
    execFileSync("tar", ["-x", "-C", tmp], { input: archive });
    provideDependencies(tmp);
    compile(tmp);
  });
  return dir;
}

/** The server as the checkout has it, uncommitted changes included, without touching its dist/. */
function buildCheckout(dir) {
  for (const input of INPUTS) fs.cpSync(path.join(ROOT, input), path.join(dir, input), { recursive: true });
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  // Coverage is read back through the source maps, and a comment left in would map like code.
  compile(dir, ["--sourceMap", "--removeComments"]);
  return dir;
}

module.exports = { ROOT, INPUTS, buildCommit, buildCheckout };
