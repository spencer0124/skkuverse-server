#!/usr/bin/env node
/**
 * Add the extra 자→인 shuttles of Wednesday 2026-12-23 to campus-jain.
 *
 * The school runs 10 buses from 10:30 to 13:00 for the 연석전체학생총회, from
 * the usual boarding place opposite the N Center to the front of the 600th
 * Anniversary Hall. A `replace` override serves only its own entries for the
 * day, so it also carries the regular 13:30 run, the one run the usual
 * timetable has that day.
 *
 * Usage:
 *   node scripts/seed-jain-extra-2026-12-23.js --dry-run   # print, write nothing
 *   node scripts/seed-jain-extra-2026-12-23.js             # write to bus_campus_dev
 *   node scripts/seed-jain-extra-2026-12-23.js --prod      # write to bus_campus
 *
 * Idempotent: replaceOne upserts on the unique {serviceId, date} index from
 * src/bus/schedule/bus-schedule.repository.ts, so a rerun writes the same
 * document. A past date is never read again, so the override needs no cleanup.
 */
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { MongoClient } = require("mongodb");
const { assertValidOverrides } = require("./lib/bus-overrides-validator");
const { nodeEnvOf, resolveDbName } = require("./lib/db-name");

const SERVICE_ID = "campus-jain";
const DATE = "2026-12-23";
const NOTICE = {
  style: "info",
  text: "연석전체학생총회 참여를 위해 12/23(수) 자→인 셔틀을 10대 운행합니다. N센터 맞은편(기존 탑승 장소)에서 출발해 600주년기념관 앞에 도착해요. 13:30은 기존 차량이에요.",
};
// [departure time, buses on that run]. The second stop of each run is estimated, so its time is null.
const RUNS = [
  ["10:30", 1],
  ["11:00", 2],
  ["11:30", 2],
  ["12:00", 2],
  ["12:30", 1],
  ["13:00", 2],
  ["13:30", 1],
];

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

function buildDocument() {
  return {
    serviceId: SERVICE_ID,
    date: DATE,
    type: "replace",
    label: null,
    notices: [NOTICE],
    entries: RUNS.map(([time, busCount]) => ({
      time,
      routeType: "regular",
      busCount,
      notes: null,
      stopTimes: [time, null],
    })),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dbName = resolveDbName("MONGO_DB_NAME_BUS_CAMPUS", nodeEnvOf(args.prod));
  const doc = buildDocument();
  assertValidOverrides([doc]);

  console.log(`database   ${dbName}${args.prod ? "   <- PRODUCTION" : "   (dev — pass --prod for production)"}`);
  console.log(JSON.stringify(doc, null, 2));

  if (args.dryRun) {
    console.log("\n--dry-run: nothing written.");
    return;
  }

  const client = new MongoClient(process.env.MONGO_URL);
  await client.connect();
  try {
    const col = client.db(dbName).collection("bus_overrides");
    const res = await col.replaceOne({ serviceId: doc.serviceId, date: doc.date }, doc, { upsert: true });
    const what = res.upsertedCount ? "inserted" : res.modifiedCount ? "replaced" : "unchanged";
    console.log(`\n${doc.date} ${doc.serviceId}  ${what}`);

    const stored = await col.findOne({ serviceId: doc.serviceId, date: doc.date }, { projection: { _id: 0 } });
    const matches = isDeepStrictEqual(stored, doc);
    console.log(matches ? "stored document matches." : "stored document differs from the one above.");
    if (!matches) {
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
