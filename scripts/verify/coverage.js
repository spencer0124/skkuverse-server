const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { SourceMap } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// V8 counts the `}` after a last `return` as never run, so a mapping of punctuation alone says nothing.
const PUNCTUATION = "{}()[];, ";

const git = (root, ...args) => execFileSync("git", ["-C", root, "-c", "core.quotePath=false", ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const isServerCode = (file) => file.endsWith(".ts") && !file.endsWith(".spec.ts") && !file.endsWith(".d.ts");
const span = (first, count) => Array.from({ length: count }, (_, i) => first + i);
const distinct = (values) => [...new Set(values)];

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
        const startsHere = entry.generatedLine === line && entry.generatedColumn === column;
        if (startsHere && !PUNCTUATION.includes(text[column])) positions.push({ offset: offset + column, line: entry.originalLine + 1 });
      }
      offset += text.length + 1;
    });
  return positions;
}

function readCoverage(coverageDir) {
  const files = fs.existsSync(coverageDir) ? fs.readdirSync(coverageDir) : [];
  if (files.length === 0) throw new Error("no coverage was written");
  const runs = new Map();
  for (const file of files) {
    for (const { url, functions } of JSON.parse(fs.readFileSync(path.join(coverageDir, file), "utf8")).result) {
      runs.set(url, [...(runs.get(url) ?? []), functions]);
    }
  }
  return runs;
}

// V8's ranges nest, so the smallest one around a place says how often it ran.
function countAt(functions, offset) {
  let inner;
  for (const { ranges } of functions) {
    for (const range of ranges) {
      if (offset < range.startOffset || offset >= range.endOffset) continue;
      if (inner === undefined || range.endOffset - range.startOffset < inner.endOffset - inner.startOffset) inner = range;
    }
  }
  return inner?.count ?? 0;
}

/**
 * Of the changed lines, those holding code that no process ran, in the build at `buildDir`. A line that ran only in
 * part is among them. `checked` is how many changed lines hold code.
 */
function linesNotRun({ changed, buildDir, coverageDir }) {
  if (changed.size === 0) return { checked: 0, notRun: [] };
  const runs = readCoverage(coverageDir);
  const notRun = [];
  let checked = 0;
  for (const [file, lines] of [...changed].sort()) {
    const compiled = path.join(buildDir, "dist", file.replace(/\.ts$/, ".js"));
    if (!fs.existsSync(compiled)) continue;
    const imports = importLines(path.join(buildDir, file));
    const wanted = new Set(lines.filter((line) => !imports.has(line)));
    const positions = codePositions(compiled).filter(({ line }) => wanted.has(line));
    const seen = runs.get(pathToFileURL(fs.realpathSync(compiled)).href) ?? [];
    const missed = positions.filter(({ offset }) => !seen.some((functions) => countAt(functions, offset) > 0));
    checked += distinct(positions.map(({ line }) => line)).length;
    if (missed.length > 0) notRun.push({ file, lines: distinct(missed.map(({ line }) => line)).sort((a, b) => a - b) });
  }
  return { checked, notRun };
}

module.exports = { changedLines, linesNotRun };
