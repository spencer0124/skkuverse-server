const fs = require("node:fs");
const path = require("node:path");

const TARGETS = ["dev", "prod"];

function workingFilePath(root, target, dataset) {
  return path.join(root, ".data", target, `${dataset}.json`);
}

function writeWorkingFile(file, { dataset, target, baseRevision, pulledAt, data }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ dataset, target, baseRevision, pulledAt, data }, null, 2)}\n`);
}

function readWorkingFile(file) {
  if (!fs.existsSync(file)) throw new Error(`no working file at ${file}: run \`pull\` first`);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new Error(`${file} is not valid JSON: ${err.message}`, { cause: err });
  }
  const problems = [
    typeof parsed?.dataset !== "string" && "`dataset` is not a string",
    !TARGETS.includes(parsed?.target) && "`target` is not \"dev\" or \"prod\"",
    !(Number.isInteger(parsed?.baseRevision) && parsed.baseRevision > 0) && "`baseRevision` is not a positive integer",
    !(parsed && "data" in parsed) && "`data` is missing",
  ].filter(Boolean);
  if (problems.length > 0) {
    throw new Error(`${file} is not a working file written by \`pull\`: ${problems.join("; ")}`);
  }
  return parsed;
}

module.exports = { readWorkingFile, workingFilePath, writeWorkingFile };
