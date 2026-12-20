#!/usr/bin/env node
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });
const { MongoClient } = require("mongodb");

const DRY_RUN = process.argv.includes("--dry-run");
const PROD = process.argv.includes("--prod");

function resolveDbName() {
  const base = process.env.MONGO_NOTICES_DB_NAME;
  if (!base) {
    throw new Error("MONGO_NOTICES_DB_NAME not set in .env");
  }
  if (PROD) return base;
  if (process.env.NODE_ENV === "test") return `${base}_test`;
  return `${base}_dev`;
}

const INDEX_NAME = "dispatch_pending_idx";
const DESIRED_KEY = { date: -1 };
const DESIRED_OPTIONS = {
  partialFilterExpression: {
    pushedAt: null,
    aiSummaryAt: { $type: "date" },
  },
  name: INDEX_NAME,
};

function sameKey(a, b) {
  return JSON.stringify(a || {}) === JSON.stringify(b);
}

async function main() {
  const url = process.env.MONGO_URL;
  if (!url) {
    console.error("MONGO_URL not set in .env");
    process.exit(1);
  }

  const client = new MongoClient(url);
  await client.connect();

  const dbName = resolveDbName();
  const collName = process.env.MONGO_NOTICES_COLLECTION || "notices";
  const col = client.db(dbName).collection(collName);
  console.log(
    `Target: ${dbName}.${collName}` +
      (PROD ? "   ← PRODUCTION" : "   (dev — pass --prod for production)") +
      (DRY_RUN ? "   [DRY-RUN]" : ""),
  );

  const pendingBefore = await col.countDocuments({
    pushedAt: null,
    aiSummaryAt: { $type: "date" },
    isDeleted: { $ne: true },
  });
  console.log(`Claimable docs before: ${pendingBefore}`);

  const existing = (await col.indexes()).find((i) => i.name === INDEX_NAME);

  if (existing && sameKey(existing.key, DESIRED_KEY)) {
    console.log(`"${INDEX_NAME}" already keyed ${JSON.stringify(DESIRED_KEY)}; nothing to do.`);
  } else if (existing) {
    console.log(
      `"${INDEX_NAME}" is keyed ${JSON.stringify(existing.key)} — re-keying to ${JSON.stringify(DESIRED_KEY)}.`,
    );
    if (DRY_RUN) {
      console.log(`[DRY-RUN] Would dropIndex("${INDEX_NAME}") then createIndex(...)`);
    } else {
      await col.dropIndex(INDEX_NAME);
      console.log(`Dropped: ${INDEX_NAME}`);
      console.log(`Created: ${await col.createIndex(DESIRED_KEY, DESIRED_OPTIONS)}`);
    }
  } else if (DRY_RUN) {
    console.log(`[DRY-RUN] Would createIndex(${JSON.stringify(DESIRED_KEY)}, ...)`);
  } else {
    console.log(`Created: ${await col.createIndex(DESIRED_KEY, DESIRED_OPTIONS)}`);
  }

  const pendingAfter = await col.countDocuments({
    pushedAt: null,
    aiSummaryAt: { $type: "date" },
    isDeleted: { $ne: true },
  });
  console.log(`Claimable docs after:  ${pendingAfter}`);
  if (pendingAfter !== pendingBefore) {
    console.error("REGRESSION: this script must not change document state.");
    process.exitCode = 1;
  }

  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
