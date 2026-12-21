"use strict";

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.join(__dirname, "..", "..");

function distLoader(root = REPO_ROOT) {
  const base = path.join(root, "dist", "src");
  if (!fs.existsSync(base)) {
    throw new Error(`${path.relative(process.cwd(), base) || base} is missing: run \`npm run build\` first.`);
  }
  return (relativePath) => require(path.join(base, relativePath));
}

module.exports = { distLoader };
