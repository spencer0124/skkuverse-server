const { readDataset } = require("./datasets/store");
const { upsertDocs } = require("./upsert-docs");

function resolveDbName() {
  const base = process.env.MONGO_EVENTMAP_DB_NAME;
  if (!base) {
    throw new Error("MONGO_EVENTMAP_DB_NAME not set in .env");
  }
  const nodeEnv = process.env.NODE_ENV || "development";
  if (nodeEnv === "production") return base;
  if (nodeEnv === "test") return `${base}_test`;
  return `${base}_dev`;
}

function resolveContentDbName() {
  const base = process.env.MONGO_CONTENT_DB_NAME;
  if (!base) {
    throw new Error("MONGO_CONTENT_DB_NAME not set in .env");
  }
  const nodeEnv = process.env.NODE_ENV || "development";
  if (nodeEnv === "production") return base;
  if (nodeEnv === "test") return `${base}_test`;
  return `${base}_dev`;
}

async function readMiniAppIds(db) {
  const stored = await readDataset(db, "miniapps");
  if (!stored) {
    throw new Error(`no miniapps dataset in ${db.databaseName}: push it with \`npm run data -- push miniapps\` first`);
  }
  return stored.data.index.miniApps.map((entry) => entry.id);
}

const COMPARED_FIELDS = [
  "layerSetId",
  "campus",
  "category",
  "location",
  "title",
  "subtitle",
  "hours",
  "fields",
  "actions",
  "order",
  "facets",
  "orderByOption",
  "detail",
];

async function upsertPlaces(collection, docs, now) {
  return upsertDocs(collection, docs, now, COMPARED_FIELDS);
}

async function ensureActivation(collection, layerSetId, now) {
  const result = await collection.updateOne(
    { _id: layerSetId },
    {
      $setOnInsert: {
        activeFrom: null,
        activeUntil: null,
        enabled: false,
        updatedAt: now,
      },
    },
    { upsert: true },
  );
  return { created: result.upsertedCount === 1 };
}

async function enableActivation(collection, layerSetId, now, activeFrom, activeUntil) {
  await collection.updateOne(
    { _id: layerSetId },
    { $set: { enabled: true, activeFrom, activeUntil, updatedAt: now } },
    { upsert: true },
  );
}

module.exports = {
  enableActivation,
  ensureActivation,
  readMiniAppIds,
  resolveContentDbName,
  resolveDbName,
  upsertPlaces,
};
