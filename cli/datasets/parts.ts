import { createHash } from "node:crypto";
import type { Db, Document } from "mongodb";
import { isDuplicateKey } from "./store";

const PARTS = "dataset_parts";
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

export async function storeParts(db: Db, dataset: string, storedParts: ReadonlyArray<Omit<StoredPart, "summary">>, { by, now }: { by: string; now: Date }): Promise<PartsStored> {
  for (const part of storedParts) {
    try {
      // The filter holds the full hash, so a stored id with another hash makes the upsert's insert a duplicate key.
      await partsOf(db).updateOne(
        { _id: part.partId, sha256: part.sha256 },
        { $setOnInsert: { dataset, key: part.key, data: part.data, savedBy: by }, $max: { savedAt: now } },
        { upsert: true },
      );
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      return { ok: false, reason: "collision", partId: part.partId };
    }
  }
  return { ok: true };
}

export async function readParts(db: Db, manifest: Manifest): Promise<{ parts: Array<Pick<StoredPart, "key" | "partId" | "data">>; missing: string[] }> {
  const ids = manifest.parts.map((entry) => entry.partId);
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
