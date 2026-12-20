const { createHash } = require("node:crypto");
const store = require("./store");

const DATASETS = "datasets";
const PARTS = "dataset_parts";
const REVISIONS = "dataset_revisions";
const PART_GRACE_MS = 60 * 60 * 1000;
const PART_ID_HASH_LENGTH = 16;
const DUPLICATE_KEY = 11000;

function sortedJson(value) {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, each]) => `${JSON.stringify(key)}:${sortedJson(each)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const canonicalJson = (value) => sortedJson(JSON.parse(JSON.stringify(value)));

function toStoredPart(dataset, { key, data, summary }) {
  const json = canonicalJson(data);
  const sha256 = createHash("sha256").update(json).digest("hex");
  return { key, partId: `${dataset}/${key}@${sha256.slice(0, PART_ID_HASH_LENGTH)}`, sha256, data: JSON.parse(json), summary };
}

function toManifest(storedParts) {
  const entries = storedParts.map(({ key, partId, summary }) => ({ key, partId, summary }));
  return { parts: entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) };
}

const partIdsOf = (manifest) => (Array.isArray(manifest?.parts) ? manifest.parts.map((entry) => entry.partId) : []);

async function storeParts(db, dataset, storedParts, { by, now }) {
  const collection = db.collection(PARTS);
  for (const part of storedParts) {
    try {
      // The filter holds the full hash, so a stored id with another hash makes the upsert's insert a duplicate key.
      await collection.updateOne(
        { _id: part.partId, sha256: part.sha256 },
        { $setOnInsert: { dataset, key: part.key, data: part.data, savedBy: by }, $max: { savedAt: now } },
        { upsert: true },
      );
    } catch (err) {
      if (err.code !== DUPLICATE_KEY) throw err;
      return { ok: false, reason: "collision", partId: part.partId };
    }
  }
  return { ok: true };
}

async function collectGarbage(db, dataset, { now }) {
  const collection = db.collection(PARTS);
  await collection.createIndex({ dataset: 1 });
  const header = await db.collection(DATASETS).findOne({ _id: dataset }, { projection: { data: 1 } });
  const revisions = await db.collection(REVISIONS).find({ dataset }, { projection: { "data.parts.partId": 1 } }).toArray();
  const named = new Set([header, ...revisions].flatMap((doc) => partIdsOf(doc?.data)));
  const result = await collection.deleteMany({
    dataset,
    _id: { $nin: [...named] },
    savedAt: { $lt: new Date(now.getTime() - PART_GRACE_MS) },
  });
  return { deleted: result.deletedCount };
}

async function collectingGarbage(db, dataset, now, result) {
  if (!result.ok) return result;
  try {
    await collectGarbage(db, dataset, { now });
    return result;
  } catch (err) {
    return { ...result, garbageError: `${err.name}: ${err.message}` };
  }
}

async function readParts(db, manifest) {
  const ids = partIdsOf(manifest);
  const docs = await db.collection(PARTS).find({ _id: { $in: ids } }).toArray();
  const byId = new Map(docs.map((doc) => [doc._id, doc]));
  return {
    parts: manifest.parts.filter((entry) => byId.has(entry.partId)).map(({ key, partId }) => ({ key, partId, data: byId.get(partId).data })),
    missing: ids.filter((id) => !byId.has(id)),
  };
}

async function writeParted(db, dataset, parts, meta, writeHeader) {
  const storedParts = parts.map((part) => toStoredPart(dataset, part));
  const stored = await storeParts(db, dataset, storedParts, meta);
  if (!stored.ok) return stored;
  return collectingGarbage(db, dataset, meta.now, await writeHeader(toManifest(storedParts)));
}

function restore(db, dataset, parts, { by, now }) {
  return storeParts(db, dataset, parts.map((part) => toStoredPart(dataset, part)), { by, now });
}

function create(db, dataset, parts, { by, now, note }) {
  return writeParted(db, dataset, parts, { by, now }, (manifest) => store.create(db, dataset, manifest, { by, now, note }));
}

function push(db, dataset, parts, { baseRevision, by, now, note }) {
  return writeParted(db, dataset, parts, { by, now }, (manifest) => store.push(db, dataset, manifest, { baseRevision, by, now, note }));
}

async function rollback(db, dataset, to, { baseRevision, by, now, note }) {
  const found = await store.readRevision(db, dataset, to);
  if (!found.ok) return found;
  const { missing } = await readParts(db, found.entry.data);
  if (missing.length > 0) return { ok: false, reason: "missing-parts", partIds: missing };
  return collectingGarbage(db, dataset, now, await store.rollback(db, dataset, to, { baseRevision, by, now, note }));
}

async function copy(source, target, dataset, { sourceRevision, baseRevision, by, now, note }) {
  const from = await store.readDataset(source, dataset);
  if (from === null || from.revision !== sourceRevision) return store.copy(source, target, dataset, { sourceRevision, baseRevision, by, now, note });
  const found = await readParts(source, from.data);
  if (found.missing.length > 0) return { ok: false, reason: "missing-parts", partIds: found.missing };
  const docs = await source.collection(PARTS).find({ _id: { $in: found.parts.map((part) => part.partId) } }).toArray();
  const copied = await storeParts(target, dataset, docs.map((doc) => ({ partId: doc._id, sha256: doc.sha256, key: doc.key, data: doc.data })), { by, now });
  if (!copied.ok) return copied;
  return collectingGarbage(target, dataset, now, await store.copy(source, target, dataset, { sourceRevision, baseRevision, by, now, note }));
}

module.exports = { PART_GRACE_MS, collectGarbage, copy, create, push, readParts, restore, rollback, toManifest, toStoredPart };
