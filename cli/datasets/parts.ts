import { createHash } from "node:crypto";
import type { Db, Document } from "mongodb";
import * as store from "./store";

const PARTS = "dataset_parts";
const REVISIONS = "dataset_revisions";
export const PART_GRACE_MS = 60 * 60 * 1000;
const PART_ID_HASH_LENGTH = 16;

export interface Part {
  key: string;
  data: unknown;
  summary?: unknown;
}

export interface StoredPart extends Part {
  partId: string;
  sha256: string;
}

export interface ManifestEntry {
  key: string;
  partId: string;
  summary?: unknown;
}

export interface Manifest {
  parts: ManifestEntry[];
}

interface PartDocument extends Document {
  _id: string;
  dataset: string;
  key: string;
  sha256: string;
  data: unknown;
  savedAt: Date;
  savedBy: string;
}

type PartsStored = { ok: true } | { ok: false; reason: "collision"; partId: string };
type MissingParts = { ok: false; reason: "missing-parts"; partIds: string[] };

const partsOf = (db: Db) => db.collection<PartDocument>(PARTS);

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, each]) => `${JSON.stringify(key)}:${sortedJson(each)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const canonicalJson = (value: unknown): string => sortedJson(JSON.parse(JSON.stringify(value)));

export function toStoredPart(dataset: string, { key, data, summary }: Part): StoredPart {
  const json = canonicalJson(data);
  const sha256 = createHash("sha256").update(json).digest("hex");
  return { key, partId: `${dataset}/${key}@${sha256.slice(0, PART_ID_HASH_LENGTH)}`, sha256, data: JSON.parse(json), summary };
}

export function toManifest(storedParts: ReadonlyArray<ManifestEntry>): Manifest {
  const entries = storedParts.map(({ key, partId, summary }) => ({ key, partId, summary }));
  return { parts: entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) };
}

const isManifest = (data: unknown): data is Manifest => Array.isArray((data as Partial<Manifest> | null | undefined)?.parts);
const partIdsOf = (manifest: unknown): string[] => (isManifest(manifest) ? manifest.parts.map((entry) => entry.partId) : []);

export async function storeParts(db: Db, dataset: string, storedParts: ReadonlyArray<Omit<StoredPart, "summary">>, { by, now }: store.Author): Promise<PartsStored> {
  for (const part of storedParts) {
    try {
      // The filter holds the full hash, so a stored id with another hash makes the upsert's insert a duplicate key.
      await partsOf(db).updateOne(
        { _id: part.partId, sha256: part.sha256 },
        { $setOnInsert: { dataset, key: part.key, data: part.data, savedBy: by }, $max: { savedAt: now } },
        { upsert: true },
      );
    } catch (err) {
      if (!store.isDuplicateKey(err)) throw err;
      return { ok: false, reason: "collision", partId: part.partId };
    }
  }
  return { ok: true };
}

export async function collectGarbage(db: Db, dataset: string, { now }: { now: Date }): Promise<{ deleted: number }> {
  const collection = partsOf(db);
  await collection.createIndex({ dataset: 1 });
  const header = await db.collection<store.DatasetDocument>(store.DATASETS).findOne({ _id: dataset }, { projection: { data: 1 } });
  const revisions = await db.collection(REVISIONS).find({ dataset }, { projection: { "data.parts.partId": 1 } }).toArray();
  const named = new Set([header, ...revisions].flatMap((doc) => partIdsOf(doc?.data)));
  const result = await collection.deleteMany({
    dataset,
    _id: { $nin: [...named] },
    savedAt: { $lt: new Date(now.getTime() - PART_GRACE_MS) },
  });
  return { deleted: result.deletedCount };
}

async function collectingGarbage<T extends { ok: boolean }>(db: Db, dataset: string, now: Date, result: T): Promise<T & { garbageError?: string }> {
  if (!result.ok) return result;
  try {
    await collectGarbage(db, dataset, { now });
    return result;
  } catch (err) {
    const { name, message } = err as Error;
    return { ...result, garbageError: `${name}: ${message}` };
  }
}

export async function readParts(db: Db, manifest: Manifest): Promise<{ parts: Array<Pick<StoredPart, "key" | "partId" | "data">>; missing: string[] }> {
  const ids = partIdsOf(manifest);
  const docs = await partsOf(db)
    .find({ _id: { $in: ids } })
    .toArray();
  const byId = new Map(docs.map((doc) => [doc._id, doc]));
  return {
    parts: manifest.parts.flatMap(({ key, partId }) => {
      const doc = byId.get(partId);
      return doc === undefined ? [] : [{ key, partId, data: doc.data }];
    }),
    missing: ids.filter((id) => !byId.has(id)),
  };
}

async function writeParted(
  db: Db,
  dataset: string,
  parts: readonly Part[],
  { meta, writeHeader }: { meta: store.Author; writeHeader: (manifest: Manifest) => Promise<store.WriteResult> },
): Promise<(store.WriteResult & { garbageError?: string }) | Exclude<PartsStored, { ok: true }>> {
  const storedParts = parts.map((part) => toStoredPart(dataset, part));
  const stored = await storeParts(db, dataset, storedParts, meta);
  if (!stored.ok) return stored;
  return collectingGarbage(db, dataset, meta.now, await writeHeader(toManifest(storedParts)));
}

export function restore(db: Db, dataset: string, parts: readonly Part[], { by, now }: store.Author): Promise<PartsStored> {
  return storeParts(
    db,
    dataset,
    parts.map((part) => toStoredPart(dataset, part)),
    { by, now },
  );
}

export function create(db: Db, dataset: string, parts: readonly Part[], { by, now, note }: store.Author): ReturnType<typeof writeParted> {
  return writeParted(db, dataset, parts, { meta: { by, now }, writeHeader: (manifest) => store.create(db, dataset, manifest, { by, now, note }) });
}

export function push(db: Db, dataset: string, parts: readonly Part[], { baseRevision, by, now, note }: store.Author & { baseRevision: number }): ReturnType<typeof writeParted> {
  return writeParted(db, dataset, parts, { meta: { by, now }, writeHeader: (manifest) => store.push(db, dataset, manifest, { baseRevision, by, now, note }) });
}

export async function rollback(
  db: Db,
  dataset: string,
  to: number,
  { baseRevision, by, now, note }: store.Author & { baseRevision: number },
): Promise<(Awaited<ReturnType<typeof store.rollback>> & { garbageError?: string }) | MissingParts> {
  const found = await store.readRevision(db, dataset, to);
  if (!found.ok) return found;
  const { missing } = await readParts(db, found.entry.data as Manifest);
  if (missing.length > 0) return { ok: false, reason: "missing-parts", partIds: missing };
  return collectingGarbage(db, dataset, now, await store.rollback(db, dataset, to, { baseRevision, by, now, note }));
}

export async function copy(
  source: Db,
  target: Db,
  dataset: string,
  { sourceRevision, baseRevision, by, now, note }: store.Author & { sourceRevision: number; baseRevision: number | null },
): Promise<(Awaited<ReturnType<typeof store.copy>> & { garbageError?: string }) | MissingParts | Exclude<PartsStored, { ok: true }>> {
  const from = await store.readDataset(source, dataset);
  if (from === null || from.revision !== sourceRevision) return store.copy(source, target, dataset, { sourceRevision, baseRevision, by, now, note });
  const found = await readParts(source, from.data as Manifest);
  if (found.missing.length > 0) return { ok: false, reason: "missing-parts", partIds: found.missing };
  const docs = await partsOf(source)
    .find({ _id: { $in: found.parts.map((part) => part.partId) } })
    .toArray();
  const copied = await storeParts(
    target,
    dataset,
    docs.map((doc) => ({ partId: doc._id, sha256: doc.sha256, key: doc.key, data: doc.data })),
    { by, now },
  );
  if (!copied.ok) return copied;
  return collectingGarbage(target, dataset, now, await store.copy(source, target, dataset, { sourceRevision, baseRevision, by, now, note }));
}
