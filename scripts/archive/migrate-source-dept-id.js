#!/usr/bin/env node
require("dotenv").config();
const { MongoClient } = require("mongodb");
const config = require("../../src/infra/config");

const DRY_RUN = process.argv.includes("--dry-run");

async function main() {
  const url = process.env.MONGO_URL;
  if (!url) {
    console.error("MONGO_URL not set in .env");
    process.exit(1);
  }

  const client = new MongoClient(url);
  await client.connect();
  console.log("Connected to MongoDB");

  const dbName = config.notices.dbName;
  const collName = config.notices.collections.notices;
  console.log(`Target: ${dbName}.${collName}${DRY_RUN ? "  [DRY-RUN]" : ""}`);

  const col = client.db(dbName).collection(collName);

  const totalBefore = await col.countDocuments({});
  const withLegacy = await col.countDocuments({ sourceDeptId: { $exists: true } });
  const withNew = await col.countDocuments({ sourceId: { $exists: true } });
  console.log("Before:", { totalBefore, withLegacy, withNew });

  if (withLegacy === 0) {
    console.log("Nothing to migrate (no docs with sourceDeptId). Skipping field rename.");
  } else if (DRY_RUN) {
    console.log(`[DRY-RUN] Would rename sourceDeptId → sourceId on ${withLegacy} docs`);
  } else {
    const preIndexes = await col.indexes();
    const preLegacy = preIndexes.filter((i) => i.name && i.name.includes("sourceDeptId"));
    for (const idx of preLegacy) {
      console.log(`Dropping legacy index before update: ${idx.name}`);
      await col.dropIndex(idx.name);
    }

    const result = await col.updateMany(
      { sourceDeptId: { $exists: true } },
      [
        { $set: { sourceId: "$sourceDeptId" } },
        { $unset: "sourceDeptId" },
      ],
    );
    console.log("Update result:", {
      matched: result.matchedCount,
      modified: result.modifiedCount,
    });
  }

  const totalAfter = await col.countDocuments({});
  const stillLegacy = await col.countDocuments({ sourceDeptId: { $exists: true } });
  const nowNew = await col.countDocuments({ sourceId: { $exists: true } });
  console.log("After:", { totalAfter, stillLegacy, nowNew });

  if (!DRY_RUN) {
    if (totalAfter !== totalBefore) {
      console.error(`MISMATCH: doc count changed (${totalBefore} → ${totalAfter})`);
      process.exit(1);
    }
    if (stillLegacy !== 0) {
      console.error(`MISMATCH: ${stillLegacy} docs still have sourceDeptId`);
      process.exit(1);
    }
    if (nowNew !== totalBefore) {
      console.error(
        `MISMATCH: nowNew(${nowNew}) !== totalBefore(${totalBefore}) — some docs may have been missing sourceDeptId pre-migration`,
      );
    }
  }

  const indexes = await col.indexes();
  const legacyIndexes = indexes.filter((i) => i.name && i.name.includes("sourceDeptId"));
  if (legacyIndexes.length === 0) {
    console.log("No legacy sourceDeptId indexes found.");
  } else if (DRY_RUN) {
    console.log(`[DRY-RUN] Would drop ${legacyIndexes.length} legacy index(es):`,
      legacyIndexes.map((i) => i.name));
  } else {
    for (const idx of legacyIndexes) {
      console.log(`Dropping index: ${idx.name}`);
      await col.dropIndex(idx.name);
    }
  }

  console.log("Done.");
  await client.close();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
