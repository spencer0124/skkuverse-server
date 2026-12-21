const { readDataset } = require("./datasets/store");

async function readMiniAppIds(db) {
  const stored = await readDataset(db, "miniapps");
  if (!stored) {
    throw new Error(`no miniapps dataset in ${db.databaseName}: push it with \`npm run data -- push miniapps\` first`);
  }
  return stored.data.index.miniApps.map((entry) => entry.id);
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
};
