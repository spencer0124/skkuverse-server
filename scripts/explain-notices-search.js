/**
 * Run:
 *   cd skkuverse-server
 *   NODE_ENV=production node scripts/explain-notices-search.js
 * It reads MONGO_URL from the environment or .env. NODE_ENV=production reads the bare database name and any
 * other value reads the `_dev` one.
 *
 * Read-only: only .find().explain() calls; no schema/doc writes.
 * Exits 0 on PASS, 1 on FAIL, 2 on connection / data error.
 */

require("dotenv").config();
const { MongoClient } = require("mongodb");

const config = {
  env: process.env.NODE_ENV,
  notices: {
    dbName: process.env.NODE_ENV === "production" ? process.env.MONGO_NOTICES_DB_NAME : `${process.env.MONGO_NOTICES_DB_NAME}_dev`,
    collections: { notices: process.env.MONGO_NOTICES_COLLECTION || "notices" },
    serviceStartDate: process.env.NOTICES_SERVICE_START_DATE,
  },
};
let mongoClient;
const getClient = () => (mongoClient ??= new MongoClient(process.env.MONGO_URL, { serverSelectionTimeoutMS: 5_000 }));
const closeClient = () => mongoClient?.close();

const SEARCH_TERM = "공지";
const NO_MATCH_TERM = "zzqx없는검색어zzqx";
const LIMIT = 21;
const MAX_MULTI_SOURCE_IDS = 20;

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findStage(plan, name) {
  if (!plan) return null;
  if (plan.stage === name) return plan;
  if (plan.inputStage) return findStage(plan.inputStage, name);
  if (plan.inputStages) {
    for (const s of plan.inputStages) {
      const r = findStage(s, name);
      if (r) return r;
    }
  }
  return null;
}

function buildFilter({ sourceId, sourceIds, q }) {
  const filter = { isDeleted: { $ne: true } };
  filter.sourceId = sourceIds ? { $in: sourceIds } : sourceId;

  const andClauses = [{ date: { $gte: config.notices.serviceStartDate } }];
  if (q) {
    const escaped = escapeRegex(q);
    andClauses.push({
      $or: [
        { title: { $regex: escaped, $options: "i" } },
        { "brief.bullets.text": { $regex: escaped, $options: "i" } },
      ],
    });
  }
  filter.$and = andClauses;
  return filter;
}

async function main() {
  const client = getClient();
  const col = client
    .db(config.notices.dbName)
    .collection(config.notices.collections.notices);

  console.log("> NODE_ENV:", config.env);
  console.log("> DB:", config.notices.dbName);
  console.log("> serviceStartDate:", config.notices.serviceStartDate);
  console.log("> search term:", JSON.stringify(SEARCH_TERM));

  const busiest = await col
    .aggregate([
      { $match: { isDeleted: { $ne: true } } },
      { $group: { _id: "$sourceId", n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: MAX_MULTI_SOURCE_IDS },
    ])
    .toArray();

  if (busiest.length === 0) {
    console.error("✗ No notices in DB. Re-run with NODE_ENV=production?");
    await closeClient();
    process.exit(2);
  }

  const top1 = busiest[0]._id;
  const top1Count = busiest[0].n;
  const topN = busiest.map((b) => b._id);
  const top5 = topN.slice(0, 5);
  console.log(`> busiest source: ${top1} (${top1Count} docs)`);
  console.log(`> top5 sources: ${top5.join(", ")}`);
  console.log(`> top${topN.length} sources (전체 scope stand-in): ${topN.join(", ")}`);
  if (topN.length < MAX_MULTI_SOURCE_IDS) {
    console.log(
      `⚠ only ${topN.length} sources have notices; cases 3-4 under-measure the ${MAX_MULTI_SOURCE_IDS}-source ceiling`,
    );
  }

  const indexes = await col.indexes();
  console.log("> indexes on collection:");
  for (const ix of indexes) {
    console.log(
      `    - ${ix.name} ${JSON.stringify(ix.key)}${ix.unique ? " UNIQUE" : ""}`,
    );
  }

  const HINT = { sourceId: 1, date: -1, _id: -1 };
  const SORT = { date: -1, _id: -1 };

  const cases = {
    single: {
      filter: buildFilter({ sourceId: top1, q: SEARCH_TERM }),
      hint: HINT,
    },
    multiIn: {
      filter: buildFilter({ sourceIds: top5, q: SEARCH_TERM }),
      hint: HINT,
    },
    multiIn20: {
      filter: buildFilter({ sourceIds: topN, q: SEARCH_TERM }),
      hint: HINT,
    },
    multiIn20NoMatch: {
      filter: buildFilter({ sourceIds: topN, q: NO_MATCH_TERM }),
      hint: HINT,
    },
  };

  let allPassed = true;
  const summaries = {};
  for (const [name, { filter, hint }] of Object.entries(cases)) {
    let cursor = col.find(filter).sort(SORT);
    if (hint) cursor = cursor.hint(hint);
    const explain = await cursor.limit(LIMIT).explain("executionStats");

    const plan = explain.queryPlanner.winningPlan;
    const ix = findStage(plan, "IXSCAN");
    const sort = findStage(plan, "SORT");
    const stats = explain.executionStats;

    const hasIxscan = !!ix;
    const firstIxKey = ix && Object.keys(ix.keyPattern)[0];
    const indexName = ix && ix.indexName;
    const hasInMemorySort = !!sort;

    const keysOk =
      stats.nReturned === 0
        ? stats.totalKeysExamined < 5000
        : stats.totalKeysExamined / stats.nReturned < 100;
    const timeOk = stats.executionTimeMillis < 150;
    const ixscanOk = hasIxscan && firstIxKey === "sourceId";
    const sortOk = !hasInMemorySort;

    const passed = ixscanOk && sortOk && keysOk && timeOk;
    if (!passed) allPassed = false;

    const summary = {
      ixscanOk,
      firstIxKey,
      indexName,
      sortOk,
      keysOk,
      timeOk,
      totalKeysExamined: stats.totalKeysExamined,
      totalDocsExamined: stats.totalDocsExamined,
      nReturned: stats.nReturned,
      executionTimeMillis: stats.executionTimeMillis,
      passed,
    };
    summaries[name] = summary;

    console.log(`\n=== Case: ${name} ===`);
    console.log(JSON.stringify(summary, null, 2));
  }

  await closeClient();

  console.log("\n" + "=".repeat(50));
  console.log(allPassed ? "✓ Phase 0a: PASS" : "✗ Phase 0a: FAIL");
  console.log("=".repeat(50));

  if (!allPassed) {
    console.log("\nFailing cases:");
    for (const [name, s] of Object.entries(summaries)) {
      if (!s.passed) {
        const reasons = [];
        if (!s.ixscanOk) reasons.push(`firstIxKey=${s.firstIxKey} (want sourceId)`);
        if (!s.sortOk) reasons.push("in-memory SORT present");
        if (!s.keysOk) {
          reasons.push(
            s.nReturned === 0
              ? `keysExamined=${s.totalKeysExamined} > 5000`
              : `keys/returned=${(s.totalKeysExamined / s.nReturned).toFixed(1)} > 100`,
          );
        }
        if (!s.timeOk) reasons.push(`time=${s.executionTimeMillis}ms > 150`);
        console.log(`  ${name}: ${reasons.join(", ")}`);
      }
    }
  }

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  closeClient().finally(() => process.exit(2));
});
