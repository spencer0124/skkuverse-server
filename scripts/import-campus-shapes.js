#!/usr/bin/env node
/**
 * Import the campus geometry sheet into the building DB's `campus_shapes`.
 *
 * Usage:
 *   npm run campus:shapes                       # dry run on the _dev database
 *   npm run campus:shapes -- --prod             # dry run on production
 *   npm run campus:shapes -- --apply            # write to the _dev database
 *   npm run campus:shapes -- --apply --prod     # write to production
 *
 *   --file <path>       default scripts/data/campus-shapes.json
 *   --delete-missing    with --apply, delete shapes absent from the sheet
 *
 * A dry run is the default: it validates the sheet, reports and writes nothing.
 * NODE_ENV does not choose the database.
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { MongoClient } = require("mongodb");

const { parseCampusShapesFile } = require("./lib/campus-shapes-file");
const { nodeEnvOf, resolveDbName } = require("./lib/db-name");
const { upsertChangedDocs } = require("./lib/upsert-changed-docs");

const DEFAULT_FILE = path.join(__dirname, "data", "campus-shapes.json");

function takeValue(argv, i, flag) {
  const value = argv[i];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} needs a value`);
  }
  return value;
}

function parseArgs(argv) {
  const args = { file: DEFAULT_FILE, prod: false, apply: false, deleteMissing: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--prod") args.prod = true;
    else if (arg === "--apply") args.apply = true;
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
  const dbName = resolveDbName("MONGO_BUILDING_DB_NAME", nodeEnvOf(args.prod));

  const text = fs.readFileSync(args.file, "utf8");
  const { docs, errors } = parseCampusShapesFile(text);

  console.log(`file      ${args.file}`);
  console.log(`database  ${dbName}${args.prod ? "   <- PRODUCTION" : "   (dev — pass --prod for production)"}`);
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

    if (!args.apply) {
      console.log("\n[DRY RUN] Nothing written. Pass --apply to write.");
      reportOrphans(orphans, args.deleteMissing);
      return;
    }

    const summary = await upsertChangedDocs(shapes, docs, new Date());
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
  console.error(err.message);
  process.exit(1);
});
