#!/usr/bin/env node
/**
 * Import the campus geometry sheet into the building DB's `campus_shapes`.
 *
 * Usage:
 *   node scripts/import-campus-shapes.js [options]
 *
 *   --file <path>       default scripts/data/campus-shapes.json
 *   --dry-run           validate and report, write nothing
 *   --delete-missing    delete shapes absent from the sheet
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { MongoClient } = require("mongodb");

const { parseCampusShapesFile } = require("./lib/campus-shapes-file");
const { upsertDocs } = require("./lib/upsert-docs");

const DEFAULT_FILE = path.join(__dirname, "data", "campus-shapes.json");

const COMPARED_FIELDS = [
  "campus",
  "layerId",
  "geometry",
  "title",
  "subtitle",
  "skkuId",
  "order",
];

function resolveDbName() {
  const base = process.env.MONGO_BUILDING_DB_NAME;
  if (!base) throw new Error("MONGO_BUILDING_DB_NAME not set in .env");
  const env = process.env.NODE_ENV;
  if (env === "production") return base;
  if (env === "test") return `${base}_test`;
  return `${base}_dev`;
}

function takeValue(argv, i, flag) {
  const value = argv[i];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} needs a value`);
  }
  return value;
}

function parseArgs(argv) {
  const args = { file: DEFAULT_FILE, dryRun: false, deleteMissing: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--delete-missing") args.deleteMissing = true;
    else if (arg === "--file") args.file = takeValue(argv, ++i, "--file");
    else throw new Error(`unknown argument: ${arg}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const mongoUrl = process.env.MONGO_URL;
  if (!mongoUrl) {
    console.error("MONGO_URL not set in .env");
    process.exit(1);
  }
  const dbName = resolveDbName();

  const text = fs.readFileSync(args.file, "utf8");
  const { docs, errors } = parseCampusShapesFile(text);

  console.log(`file      ${args.file}`);
  console.log(`database  ${dbName}`);
  console.log(`parsed    ${docs.length} shape(s), ${errors.length} problem(s)`);

  if (errors.length > 0) {
    console.error("\nRejected — nothing was written:");
    for (const e of errors) console.error(`  ${e}`);
    process.exit(1);
  }

  const client = new MongoClient(mongoUrl);
  await client.connect();
  try {
    const shapes = client.db(dbName).collection("campus_shapes");

    const ids = docs.map((d) => d._id);
    const orphans = await shapes
      .find({ _id: { $nin: ids } }, { projection: { _id: 1 } })
      .toArray();

    if (args.dryRun) {
      console.log("\nDRY RUN — no writes performed.");
      reportOrphans(orphans, args.deleteMissing);
      return;
    }

    const summary = await upsertDocs(shapes, docs, new Date(), COMPARED_FIELDS);
    console.log(
      `\nshapes    ${summary.inserted} inserted, ${summary.updated} updated, ` +
        `${summary.unchanged} unchanged`,
    );

    if (args.deleteMissing && orphans.length > 0) {
      const result = await shapes.deleteMany({ _id: { $in: orphans.map((o) => o._id) } });
      console.log(`deleted   ${result.deletedCount} shape(s) absent from the sheet`);
    } else {
      reportOrphans(orphans, args.deleteMissing);
    }
  } finally {
    await client.close();
  }
}

function reportOrphans(orphans, deleteMissing) {
  if (orphans.length === 0) return;
  const ids = orphans.map((o) => o._id).join(", ");
  console.log(
    deleteMissing
      ? `\nwould delete ${orphans.length} shape(s) absent from the sheet: ${ids}`
      : `\n${orphans.length} shape(s) in Mongo are absent from the sheet ` +
          `(pass --delete-missing to remove): ${ids}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
