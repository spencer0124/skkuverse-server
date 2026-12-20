// tsc only emits .js (from .ts) and copies-through .js files. JSON assets
// that are require()'d or fs.readFileSync'd at runtime must be staged into
// dist/ separately.
const fs = require("fs");
const path = require("path");

const assets = [
  ["src/notices/categories.json", "dist/src/notices/categories.json"],
  ["src/notices/sources.json", "dist/src/notices/sources.json"],
  ["src/notices/exclude-reasons.json", "dist/src/notices/exclude-reasons.json"],
  ["src/building/place/place-lexicon.json", "dist/src/building/place/place-lexicon.json"],
];

for (const [src, dest] of assets) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest);
  process.stdout.write(`  copied ${src} → ${dest}\n`);
}

fs.rmSync("dist/__tests__", { recursive: true, force: true });
process.stdout.write("  stripped dist/__tests__\n");

const specs = fs
  .readdirSync("dist", { recursive: true, encoding: "utf8" })
  .filter((f) => /\.spec\.js$/.test(f));
if (specs.length > 0) {
  process.stderr.write(
    `  dist/ contains compiled specs (check the exclude in tsconfig.build.json):\n${specs
      .map((f) => `    dist/${f}\n`)
      .join("")}`,
  );
  process.exit(1);
}
