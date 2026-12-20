#!/usr/bin/env node
require("dotenv").config();
const { MongoClient } = require("mongodb");
const config = require("../../src/infra/config");

const DRY_RUN = process.argv.includes("--dry-run");

const PARTIAL_INDEX_NAME = "dispatch_pending_idx";
const PARTIAL_INDEX_SPEC = { crawledAt: -1 };
const PARTIAL_INDEX_OPTIONS = {
  partialFilterExpression: {
    pushedAt: null,
    aiSummaryAt: { $type: "date" },
  },
  name: PARTIAL_INDEX_NAME,
};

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
  const withPushedAt = await col.countDocuments({ pushedAt: { $exists: true } });
  const missingPushedAt = await col.countDocuments({ pushedAt: { $exists: false } });
  const indexesBefore = await col.indexes();
  const partialBefore = indexesBefore.find((i) => i.name === PARTIAL_INDEX_NAME);
  console.log("Before:", {
    totalBefore,
    withPushedAt,
    missingPushedAt,
    partialIndexAlreadyExists: !!partialBefore,
  });

  function specsMatch(actualKey, desiredKey) {
    const a = JSON.stringify(actualKey || {});
    const b = JSON.stringify(desiredKey);
    return a === b;
  }

  if (partialBefore && specsMatch(partialBefore.key, PARTIAL_INDEX_SPEC)) {
    console.log(
      `Index "${PARTIAL_INDEX_NAME}" already exists with correct spec; skipping.`,
    );
  } else if (partialBefore) {
    console.log(
      `Index "${PARTIAL_INDEX_NAME}" exists with WRONG spec ${JSON.stringify(partialBefore.key)} — needs replacement.`,
    );
    if (DRY_RUN) {
      console.log(
        `[DRY-RUN] Would dropIndex("${PARTIAL_INDEX_NAME}") then recreate with ${JSON.stringify(PARTIAL_INDEX_SPEC)}`,
      );
    } else {
      await col.dropIndex(PARTIAL_INDEX_NAME);
      console.log(`Dropped legacy index: ${PARTIAL_INDEX_NAME}`);
      const indexName = await col.createIndex(
        PARTIAL_INDEX_SPEC,
        PARTIAL_INDEX_OPTIONS,
      );
      console.log(`Recreated index: ${indexName}`);
    }
  } else if (DRY_RUN) {
    console.log(
      `[DRY-RUN] Would createIndex(${JSON.stringify(PARTIAL_INDEX_SPEC)}, ${JSON.stringify(PARTIAL_INDEX_OPTIONS)})`,
    );
  } else {
    const indexName = await col.createIndex(
      PARTIAL_INDEX_SPEC,
      PARTIAL_INDEX_OPTIONS,
    );
    console.log(`Created index: ${indexName}`);
  }

  if (missingPushedAt === 0) {
    console.log("Nothing to backfill (all docs already have pushedAt).");
  } else if (withPushedAt > 0) {
    console.log(
      `Skipping backfill: ${missingPushedAt} doc(s) lack pushedAt, but ${withPushedAt} have it (greenfield backfill already done). These ${missingPushedAt} docs were inserted since Step 0 and are legitimate push candidates — leave them unmarked.`,
    );
  } else if (DRY_RUN) {
    console.log(
      `[DRY-RUN] Would updateMany on ${missingPushedAt} docs (set pushedAt=epoch + sibling fields).`,
    );
  } else {
    const result = await col.updateMany(
      { pushedAt: { $exists: false } },
      {
        $set: {
          pushedAt: new Date(0),
          pushAttempts: 0,
          pushError: null,
          aiSummaryAt: null,
          dispatchClaimedAt: null,
        },
      },
    );
    console.log("Backfill result:", {
      matched: result.matchedCount,
      modified: result.modifiedCount,
    });
  }

  const totalAfter = await col.countDocuments({});
  const stillMissing = await col.countDocuments({ pushedAt: { $exists: false } });
  const indexesAfter = await col.indexes();
  const partialAfter = indexesAfter.find((i) => i.name === PARTIAL_INDEX_NAME);
  console.log("After:", {
    totalAfter,
    stillMissingPushedAt: stillMissing,
    partialIndexExists: !!partialAfter,
    partialIndexSpec: partialAfter
      ? { key: partialAfter.key, partialFilterExpression: partialAfter.partialFilterExpression }
      : null,
  });

  if (!DRY_RUN) {
    if (totalAfter !== totalBefore) {
      console.error(`MISMATCH: doc count changed (${totalBefore} → ${totalAfter})`);
      process.exit(1);
    }
    if (withPushedAt === 0 && stillMissing !== 0) {
      console.error(`MISMATCH: ${stillMissing} docs still missing pushedAt`);
      process.exit(1);
    }
    if (!partialAfter) {
      console.error(`MISMATCH: ${PARTIAL_INDEX_NAME} not present after run`);
      process.exit(1);
    }
    if (!specsMatch(partialAfter.key, PARTIAL_INDEX_SPEC)) {
      console.error(
        `MISMATCH: ${PARTIAL_INDEX_NAME} has wrong key ${JSON.stringify(partialAfter.key)} (expected ${JSON.stringify(PARTIAL_INDEX_SPEC)})`,
      );
      process.exit(1);
    }
  }

  console.log("Done.");
  await client.close();
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
