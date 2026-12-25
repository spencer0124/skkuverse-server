#!/usr/bin/env node
/**
 * Write the building connections of scripts/lib/connections-seed.js into the
 * building DB's `connections`. It adds and updates; it deletes nothing.
 *
 * Usage:
 *   node scripts/seed-connections.js                  # dry run on the _dev database
 *   node scripts/seed-connections.js --prod           # dry run on production
 *   node scripts/seed-connections.js --apply          # write to the _dev database
 *   node scripts/seed-connections.js --apply --prod   # write to production
 *
 * A dry run is the default: it lists the connections and writes nothing.
 * NODE_ENV does not choose the database.
 */
require("dotenv").config();
const { MongoClient } = require("mongodb");
const { CONNECTIONS, toConnectionDoc } = require("./lib/connections-seed");
const { nodeEnvOf, resolveDbName } = require("./lib/db-name");

function parseArgs(argv) {
  const args = { prod: false, apply: false };
  for (const arg of argv) {
    if (arg === "--prod") args.prod = true;
    else if (arg === "--apply") args.apply = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!process.env.MONGO_URL) throw new Error("MONGO_URL not set in .env");
  const dbName = resolveDbName("MONGO_BUILDING_DB_NAME", nodeEnvOf(args.prod));
  console.log(`database  ${dbName}${args.prod ? "   <- PRODUCTION" : "   (dev — pass --prod for production)"}`);

  const client = new MongoClient(process.env.MONGO_URL);
  await client.connect();
  try {
    await seed(client.db(dbName), args);
  } finally {
    await client.close();
  }
}

async function seed(db, args) {
  const buildingsCol = db.collection("buildings");
  const connectionsCol = db.collection("connections");

  const hsscBuildings = await buildingsCol
    .find({ campus: "hssc" }, { projection: { _id: 1, "name.ko": 1 } })
    .toArray();
  const nameToId = new Map(hsscBuildings.map((b) => [b.name.ko, b._id]));

  console.log(`Found ${hsscBuildings.length} hssc buildings`);

  const ops = [];
  for (const conn of CONNECTIONS) {
    const aId = nameToId.get(conn.a);
    const bId = nameToId.get(conn.b);

    if (aId == null) {
      console.error(`  SKIP: building "${conn.a}" not found`);
      continue;
    }
    if (bId == null) {
      console.error(`  SKIP: building "${conn.b}" not found`);
      continue;
    }

    const filter = {
      campus: "hssc",
      "a.skkuId": aId,
      "a.floor.ko": conn.aFloor.ko,
      "b.skkuId": bId,
      "b.floor.ko": conn.bFloor.ko,
    };
    const update = { $set: toConnectionDoc(conn, aId, bId) };
    ops.push({ updateOne: { filter, update, upsert: true } });
    console.log(`  ${conn.a}(${aId}) ${conn.aFloor.ko} ↔ ${conn.b}(${bId}) ${conn.bFloor.ko}`);
  }

  if (!ops.length) {
    throw new Error("no valid connections to seed");
  }
  if (!args.apply) {
    console.log("\n[DRY RUN] Nothing written. Pass --apply to write.");
    return;
  }

  const result = await connectionsCol.bulkWrite(ops);
  console.log(
    `\nBulkWrite: ${result.upsertedCount} inserted, ${result.modifiedCount} modified, ${result.matchedCount} matched`,
  );

  console.log("\n--- Verification ---");
  const all = await connectionsCol.find({}).toArray();
  console.log(`Total connections in collection: ${all.length}`);
  for (const c of all) {
    console.log(`  [${c.campus}] skkuId ${c.a.skkuId} ${c.a.floor.ko} ↔ skkuId ${c.b.skkuId} ${c.b.floor.ko}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
