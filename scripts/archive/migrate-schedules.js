#!/usr/bin/env node
require("dotenv").config();
const { MongoClient } = require("mongodb");

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) {
  console.error("MONGO_URL not set in .env");
  process.exit(1);
}

function transformEntry(doc) {
  return {
    index: doc.index,
    time: doc.operatingHours,
    routeType: doc.routeType || "regular",
    busCount: doc.busCount || 1,
    notes: doc.specialNotes || null,
  };
}

async function main() {
  const client = new MongoClient(MONGO_URL);
  await client.connect();
  console.log("Connected to MongoDB");

  const sourceDb = client.db("bus_campus");
  const targetDb = client.db("bus_campus_dev");

  const collections = {
    INJA_weekday: await sourceDb.collection("INJA_weekday").find().sort({ index: 1 }).toArray(),
    INJA_friday: await sourceDb.collection("INJA_friday").find().sort({ index: 1 }).toArray(),
    JAIN_weekday: await sourceDb.collection("JAIN_weekday").find().sort({ index: 1 }).toArray(),
    JAIN_friday: await sourceDb.collection("JAIN_friday").find().sort({ index: 1 }).toArray(),
  };

  console.log("\nSource data counts:");
  for (const [name, docs] of Object.entries(collections)) {
    console.log(`  ${name}: ${docs.length} entries`);
  }

  const schedules = [
    {
      serviceId: "campus-inja",
      patternId: "weekday",
      days: [1, 2, 3, 4],
      entries: collections.INJA_weekday.map(transformEntry),
    },
    {
      serviceId: "campus-inja",
      patternId: "friday",
      days: [5],
      entries: collections.INJA_friday.map(transformEntry),
    },
    {
      serviceId: "campus-jain",
      patternId: "weekday",
      days: [1, 2, 3, 4],
      entries: collections.JAIN_weekday.map(transformEntry),
    },
    {
      serviceId: "campus-jain",
      patternId: "friday",
      days: [5],
      entries: collections.JAIN_friday.map(transformEntry),
    },
  ];

  const overrides = [
    {
      serviceId: "campus-inja",
      date: "2026-03-01",
      type: "noService",
      label: "삼일절",
      notices: [],
      entries: [],
    },
    {
      serviceId: "campus-jain",
      date: "2026-03-01",
      type: "noService",
      label: "삼일절",
      notices: [],
      entries: [],
    },
    {
      serviceId: "campus-inja",
      date: "2026-05-05",
      type: "noService",
      label: "어린이날",
      notices: [],
      entries: [],
    },
    {
      serviceId: "campus-jain",
      date: "2026-05-05",
      type: "noService",
      label: "어린이날",
      notices: [],
      entries: [],
    },
  ];

  const schedulesCol = targetDb.collection("bus_schedules");
  const overridesCol = targetDb.collection("bus_overrides");

  await schedulesCol.deleteMany({});
  await overridesCol.deleteMany({});
  console.log("\nCleared existing dev data");

  await schedulesCol.createIndex({ serviceId: 1, patternId: 1 }, { unique: true });
  await overridesCol.createIndex({ serviceId: 1, date: 1 }, { unique: true });
  console.log("Indexes ensured");

  const schedResult = await schedulesCol.insertMany(schedules);
  console.log(`Inserted ${schedResult.insertedCount} schedule patterns`);

  const overResult = await overridesCol.insertMany(overrides);
  console.log(`Inserted ${overResult.insertedCount} overrides`);

  console.log("\n--- Verification ---");
  const allSchedules = await schedulesCol.find().toArray();
  for (const s of allSchedules) {
    console.log(`  ${s.serviceId} / ${s.patternId} (days:${JSON.stringify(s.days)}) → ${s.entries.length} entries`);
  }

  const allOverrides = await overridesCol.find().toArray();
  for (const o of allOverrides) {
    console.log(`  ${o.serviceId} / ${o.date} → ${o.type} (${o.label})`);
  }

  await client.close();
  console.log("\nDone!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
