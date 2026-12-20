#!/usr/bin/env node
/**
 * Move the 2026 semester start from Sep 1 to Aug 31.
 *
 * Usage:
 *   node scripts/unseed-vacation-2026-0831.js --dry-run   # preview, no writes
 *   node scripts/unseed-vacation-2026-0831.js             # delete from prod bus_campus
 *
 * Idempotent: re-running deletes 0 docs once the dates are gone.
 */
require("dotenv").config();
const { MongoClient } = require("mongodb");

const DRY_RUN = process.argv.includes("--dry-run");

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) {
  console.error("MONGO_URL not set in .env");
  process.exit(1);
}

const DB_NAME = "bus_campus";

const SEMESTER_START = "2026-08-31";
const SERVICE_IDS = ["campus-inja", "campus-jain"];

const filter = { date: SEMESTER_START, serviceId: { $in: SERVICE_IDS } };

async function main() {
  const client = new MongoClient(MONGO_URL);
  await client.connect();
  console.log(`Connected to MongoDB -> ${DB_NAME}`);

  const col = client.db(DB_NAME).collection("bus_overrides");

  const doomed = await col.find(filter).toArray();
  console.log(`\nOverrides to delete on ${SEMESTER_START}: ${doomed.length}`);
  doomed.forEach((d) => {
    console.log(`  ${d.date} ${d.serviceId} label=${d.label} entries=${JSON.stringify(d.entries)}`);
  });

  if (DRY_RUN) {
    console.log("\n[DRY RUN] No writes performed. Remove --dry-run to delete.");
    await client.close();
    return;
  }

  const result = await col.deleteMany(filter);
  console.log(`\nDeleted: ${result.deletedCount}`);

  const remaining = await col.countDocuments({
    serviceId: { $in: SERVICE_IDS },
    date: { $gte: SEMESTER_START },
  });
  const last = await col
    .find({ serviceId: { $in: SERVICE_IDS } })
    .sort({ date: -1 })
    .limit(2)
    .toArray();

  console.log(`\nVerification: ${remaining} override docs remain on/after ${SEMESTER_START} (expected 0)`);
  console.log("Last remaining vacation days:");
  last.forEach((d) => console.log(`  ${d.date} ${d.serviceId} label=${d.label}`));

  await client.close();
  console.log("\nDone!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
