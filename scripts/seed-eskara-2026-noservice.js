#!/usr/bin/env node
/**
 * Close the regular campus shuttle on the ESKARA 2026 days and point riders at
 * the festival shuttle.
 *
 * Usage:
 *   node scripts/seed-eskara-2026-noservice.js --dry-run   # print, write nothing
 *   node scripts/seed-eskara-2026-noservice.js             # write to bus_campus_dev
 *   node scripts/seed-eskara-2026-noservice.js --prod      # write to bus_campus
 *
 * Idempotent: replaceOne upserts on the unique {serviceId, date} index from
 * src/bus/schedule/bus-schedule.repository.ts.
 */
const path = require("node:path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { MongoClient } = require("mongodb");
const { assertValidOverrides } = require("./lib/bus-overrides-validator");

const DATES = ["2026-10-01", "2026-10-02"];
const SERVICE_IDS = ["campus-inja", "campus-jain"];
const LABEL = "홈 화면의 '축제 인자셔틀'을 확인해 주세요";
const NOTICE = {
  style: "info",
  text: "10/1–10/2 축제 기간에는 정규 셔틀도 축제 인자셔틀 시간표로 안내해요",
};

function parseArgs(argv) {
  const args = { prod: false, dryRun: false };
  for (const arg of argv) {
    if (arg === "--prod") {
      args.prod = true;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

function resolveDbName(isProd) {
  const base = process.env.MONGO_DB_NAME_BUS_CAMPUS;
  if (!base) {
    throw new Error("MONGO_DB_NAME_BUS_CAMPUS not set in .env");
  }
  return isProd ? base : `${base}_dev`;
}

function buildDocuments() {
  const docs = [];
  for (const date of DATES) {
    for (const serviceId of SERVICE_IDS) {
      docs.push({
        serviceId,
        date,
        type: "noService",
        label: LABEL,
        notices: [NOTICE],
        entries: [],
      });
    }
  }
  return docs;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dbName = resolveDbName(args.prod);
  const docs = buildDocuments();
  assertValidOverrides(docs);

  console.log(`database   ${dbName}${args.prod ? "   <- PRODUCTION" : "   (dev — pass --prod for production)"}`);
  docs.forEach((d) => console.log(`  ${d.date} ${d.serviceId}  ${d.type}  "${d.label}"`));

  if (args.dryRun) {
    console.log("\n--dry-run: nothing written.");
    return;
  }

  const client = new MongoClient(process.env.MONGO_URL);
  await client.connect();
  try {
    const col = client.db(dbName).collection("bus_overrides");
    for (const doc of docs) {
      const res = await col.replaceOne(
        { serviceId: doc.serviceId, date: doc.date },
        doc,
        { upsert: true },
      );
      const what = res.upsertedCount ? "inserted" : res.modifiedCount ? "replaced" : "unchanged";
      console.log(`  ${doc.date} ${doc.serviceId}  ${what}`);
    }

    const count = await col.countDocuments({
      serviceId: { $in: SERVICE_IDS },
      date: { $in: DATES },
      type: "noService",
    });
    console.log(`\n${count}/${docs.length} noService overrides present.`);
    if (count !== docs.length) {
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
