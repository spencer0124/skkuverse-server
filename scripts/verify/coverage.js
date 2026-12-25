const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { SourceMap } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const git = (root, ...args) => execFileSync("git", ["-C", root, "-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const isServerCode = (file) => file.endsWith(".ts") && !file.endsWith(".spec.ts") && !file.endsWith(".d.ts");
const span = (first, count) => Array.from({ length: count }, (_, i) => first + i);
const distinct = (values) => [...new Set(values)];

/**
 * Starts V8's record of which functions of the scripts under `dir` run, so call it before they load. The function it
 * returns gives the record. V8 can count every block too, as NODE_V8_COVERAGE does, but that slowed a run by a quarter.
 */
function watchFunctions(dir) {
  const session = new (require("node:inspector/promises").Session)();
  session.connect();
  session.post("Profiler.enable");
  session.post("Profiler.startPreciseCoverage", { callCount: false, detailed: false });
  const prefix = `${pathToFileURL(fs.realpathSync(dir)).href}/`;
  return async () => (await session.post("Profiler.takePreciseCoverage")).result.filter(({ url }) => url.startsWith(prefix));
}

/** The lines of src/ that differ from `base` in the checkout as it is, by file. A removed line counts as the one after it. */
function changedLines(root, base) {
  const changed = new Map();
  const diff = git(root, "diff", "-U0", "-M", "--no-color", "--no-ext-diff", "--src-prefix=a/", "--dst-prefix=b/", base, "--", "src");
  let file;
  let inHeader = false;
  for (const text of diff.split("\n")) {
    if (text.startsWith("diff --git ")) [file, inHeader] = [undefined, true];
    else if (inHeader && text.startsWith("+++ b/")) file = text.slice("+++ b/".length);
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(text);
    if (hunk === null) continue;
    inHeader = false;
    const [first, count] = [Number(hunk[1]), Number(hunk[2] ?? 1)];
    if (file !== undefined) changed.set(file, [...(changed.get(file) ?? []), ...(count === 0 ? [first + 1] : span(first, count))]);
  }
  for (const untracked of git(root, "ls-files", "--others", "--exclude-standard", "--", "src").split("\n").filter(Boolean)) {
    const lines = fs.readFileSync(path.join(root, untracked), "utf8").replace(/\n$/, "").split("\n");
    changed.set(untracked, span(1, lines.length));
  }
  return new Map([...changed].filter(([name]) => isServerCode(name)));
}

function importLines(file) {
  const ts = require("typescript");
  const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const lineOf = (position) => source.getLineAndCharacterOfPosition(position).line + 1;
  const imports = source.statements.filter((node) => ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isImportEqualsDeclaration(node));
  return new Set(imports.flatMap((node) => span(lineOf(node.getStart()), lineOf(node.end) - lineOf(node.getStart()) + 1)));
}

function codePositions(compiled) {
  const map = new SourceMap(JSON.parse(fs.readFileSync(`${compiled}.map`, "utf8")));
  const positions = [];
  let offset = 0;
  fs.readFileSync(compiled, "utf8")
    .split("\n")
    .forEach((text, line) => {
      for (let column = 0; column < text.length; column++) {
        const entry = map.findEntry(line, column);
        if (entry.generatedLine === line && entry.generatedColumn === column) positions.push({ offset: offset + column, line: entry.originalLine + 1 });
      }
      offset += text.length + 1;
    });
  return positions;
}

// V8's ranges nest, so the smallest function around a place is the one that holds it.
function ranAt(functions, offset) {
  let inner;
  for (const { ranges } of functions) {
    const [range] = ranges;
    if (offset < range.startOffset || offset >= range.endOffset) continue;
    if (inner === undefined || range.endOffset - range.startOffset < inner.endOffset - inner.startOffset) inner = range;
  }
  return inner !== undefined && inner.count > 0;
}

/**
 * Of the changed lines, those with code in a function that no process ran, in the build at `buildDir`. `ran` holds
 * each process's record from `watchFunctions`. `checked` is how many changed lines hold code.
 */
function linesNotRun({ changed, buildDir, ran }) {
  if (changed.size === 0) return { checked: 0, notRun: [] };
  if (ran.length === 0) throw new Error("no server said what it ran");
  const byUrl = new Map();
  for (const { url, functions } of ran.flat()) byUrl.set(url, [...(byUrl.get(url) ?? []), functions]);
  const notRun = [];
  let checked = 0;
  for (const [file, lines] of [...changed].sort()) {
    const compiled = path.join(buildDir, "dist", file.replace(/\.ts$/, ".js"));
    if (!fs.existsSync(compiled)) continue;
    const imports = importLines(path.join(buildDir, file));
    const wanted = new Set(lines.filter((line) => !imports.has(line)));
    const positions = codePositions(compiled).filter(({ line }) => wanted.has(line));
    const seen = byUrl.get(pathToFileURL(fs.realpathSync(compiled)).href) ?? [];
    const missed = positions.filter(({ offset }) => !seen.some((functions) => ranAt(functions, offset)));
    checked += distinct(positions.map(({ line }) => line)).length;
    if (missed.length > 0) notRun.push({ file, lines: distinct(missed.map(({ line }) => line)).sort((a, b) => a - b) });
  }
  return { checked, notRun };
}

module.exports = { changedLines, linesNotRun, watchFunctions };
