#!/usr/bin/env node
/**
 * Import the ops sheet into eventmap `places`.
 *
 * It refuses to write anything if any place is bad.
 *
 * Usage:
 *   node scripts/import-eventmap-places.js [options]
 *
 *   --file <path>          the sheet; required (scripts/data/<layerSetId>-places.json)
 *   --layer-set-id <id>    default eskara-2026
 *   --dry-run              validate and report, write nothing
 *   --delete-missing       delete places absent from the sheet
 *
 * Each `miniapp` action is checked against the mini app registry the server on
 * the same side serves: the `miniapps` dataset of the content database
 * (MONGO_CONTENT_DB_NAME, `_dev` unless NODE_ENV=production, as for eventmap).
 *
 * `--file` has no default, and with NODE_ENV=production a sheet that is not
 * real is refused before anything connects: one whose `_readme` calls it
 * synthetic, or that names an `example_club_` handle.
 */
require("dotenv").config();
const fs = require("fs");
const { MongoClient } = require("mongodb");

const { parsePlacesFile } = require("./lib/map-places-file");
const { resolveDbName } = require("./lib/db-name");
const { distLoader } = require("./lib/dist-loader");
const { ensureActivation, readMiniAppIds } = require("./lib/eventmap-db");
const { upsertChangedDocs } = require("./lib/upsert-changed-docs");

const DEFAULT_LAYER_SET_ID = "eskara-2026";

function takeValue(argv, i, flag) {
  const value = argv[i];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} needs a value`);
  }
  return value;
}

function parseArgs(argv) {
  const args = {
    file: null,
    layerSetId: DEFAULT_LAYER_SET_ID,
    dryRun: false,
    deleteMissing: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--delete-missing") args.deleteMissing = true;
    else if (arg === "--file") args.file = takeValue(argv, ++i, "--file");
    else if (arg === "--layer-set-id") args.layerSetId = takeValue(argv, ++i, "--layer-set-id");
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!args.file) throw new Error("--file is required: the sheet to import, such as scripts/data/<layerSetId>-places.json");
  if (!args.layerSetId) throw new Error("--layer-set-id needs a value");
  return args;
}

const SYNTHETIC_HANDLE = /example_club_/i;

function productionRefusal(text) {
  if (SYNTHETIC_HANDLE.test(text)) return "it names an example_club_ handle, a placeholder for a real one";
  let readme;
  try {
    readme = JSON.parse(text)._readme;
  } catch {
    return null;
  }
  const lines = Array.isArray(readme) ? readme : [readme];
  if (lines.some((line) => typeof line === "string" && /synthetic/i.test(line))) return "its _readme says it holds synthetic data";
  return null;
}

function windowHistogram(docs) {
  const counts = new Map();
  for (const doc of docs) {
    counts.set(doc.hours.length, (counts.get(doc.hours.length) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([n, places]) => `${places}×${n === 0 ? "always" : `${n}w`}`)
    .join("  ");
}

async function parseSheet(text, { layerSetId, contentDb, load }) {
  const miniAppIds = await readMiniAppIds(contentDb);
  return parsePlacesFile(text, { layerSetId, miniAppIds, load });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const text = fs.readFileSync(args.file, "utf8");
  if (process.env.NODE_ENV === "production") {
    const refusal = productionRefusal(text);
    if (refusal) throw new Error(`refusing: ${args.file} is a synthetic sheet, not one for production: ${refusal}`);
  }

  const mongoUrl = process.env.MONGO_URL;
  if (!mongoUrl) {
    console.error("MONGO_URL not set in .env");
    process.exit(1);
  }
  const dbName = resolveDbName("MONGO_EVENTMAP_DB_NAME", process.env.NODE_ENV);
  const contentDbName = resolveDbName("MONGO_CONTENT_DB_NAME", process.env.NODE_ENV);

  const load = distLoader();
  const client = new MongoClient(mongoUrl);
  await client.connect();
  try {
    const { docs, errors } = await parseSheet(text, { layerSetId: args.layerSetId, contentDb: client.db(contentDbName), load });

    console.log(`file       ${args.file}`);
    console.log(`layerSetId ${args.layerSetId}`);
    console.log(`database   ${dbName}`);
    console.log(`registry   ${contentDbName}`);
    console.log(`parsed     ${docs.length} place(s), ${errors.length} problem(s)`);
    if (docs.length > 0) console.log(`windows    ${windowHistogram(docs)}`);

    if (errors.length > 0) {
      console.error("\nRejected — nothing was written:");
      for (const e of errors) console.error(`  ${e}`);
      process.exitCode = 1;
      return;
    }

    const db = client.db(dbName);
    const places = db.collection("places");
    const activations = db.collection("activations");

    const ids = docs.map((d) => d._id);
    const orphans = await places
      .find(
        { layerSetId: args.layerSetId, _id: { $nin: ids } },
        { projection: { _id: 1 } },
      )
      .toArray();

    if (args.dryRun) {
      console.log("\nDRY RUN — no writes performed.");
      reportOrphans(orphans, args.deleteMissing, true);
      return;
    }

    const now = new Date();
    const summary = await upsertChangedDocs(places, docs, now);
    console.log(
      `\nplaces     ${summary.inserted} inserted, ${summary.updated} updated, ` +
        `${summary.unchanged} unchanged`,
    );

    if (args.deleteMissing && orphans.length > 0) {
      const result = await places.deleteMany({ _id: { $in: orphans.map((o) => o._id) } });
      console.log(`deleted    ${result.deletedCount} places absent from the sheet`);
    } else {
      reportOrphans(orphans, args.deleteMissing, false);
    }

    const activation = await ensureActivation(activations, args.layerSetId, now);
    console.log(
      activation.created
        ? `activation created (${args.layerSetId}, enabled: false)`
        : `activation already exists (${args.layerSetId}) — left untouched`,
    );
  } finally {
    await client.close();
  }
}

function reportOrphans(orphans, deleteMissing, dryRun) {
  if (orphans.length === 0) return;
  const verb = dryRun && deleteMissing ? "would be deleted" : "not in the sheet";
  console.log(`\n${orphans.length} place(s) ${verb}:`);
  for (const o of orphans) console.log(`  ${o._id}`);
  if (!deleteMissing) console.log("  (pass --delete-missing to remove them)");
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { parseArgs, parseSheet, productionRefusal, windowHistogram };
