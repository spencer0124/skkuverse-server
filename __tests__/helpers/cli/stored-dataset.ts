import type { Db } from "mongodb";
import { type Part, storeParts, toManifest, toStoredPart } from "../../../cli/datasets/parts";
import { DATASETS, type DatasetDocument } from "../../../cli/datasets/store";

interface Saved {
  by: string;
  now: Date;
}

interface Stored {
  ok: true;
  revision: number;
}

const datasetsOf = (db: Db) => db.collection<DatasetDocument>(DATASETS);

export const readDataset = (db: Db, dataset: string): Promise<DatasetDocument | null> => datasetsOf(db).findOne({ _id: dataset });

export async function create(db: Db, dataset: string, data: unknown, { by, now }: Saved): Promise<Stored> {
  await datasetsOf(db).insertOne({ _id: dataset, revision: 1, data, updatedAt: now, updatedBy: by });
  return { ok: true, revision: 1 };
}

export async function push(db: Db, dataset: string, data: unknown, { baseRevision, by, now }: Saved & { baseRevision: number }): Promise<Stored> {
  const revision = baseRevision + 1;
  const { matchedCount } = await datasetsOf(db).updateOne({ _id: dataset, revision: baseRevision }, { $set: { data, revision, updatedAt: now, updatedBy: by } });
  if (matchedCount === 0) throw new Error(`${dataset} is not stored at revision ${baseRevision}`);
  return { ok: true, revision };
}

async function storeManifest(db: Db, dataset: string, parts: readonly Part[], saved: Saved) {
  const storedParts = parts.map((part) => toStoredPart(dataset, part));
  const stored = await storeParts(db, dataset, storedParts, saved);
  if (!stored.ok) throw new Error(`the part ${stored.partId} is stored with other content`);
  return toManifest(storedParts);
}

export const createParts = async (db: Db, dataset: string, parts: readonly Part[], saved: Saved): Promise<Stored> =>
  create(db, dataset, await storeManifest(db, dataset, parts, saved), saved);

export const pushParts = async (db: Db, dataset: string, parts: readonly Part[], saved: Saved & { baseRevision: number }): Promise<Stored> =>
  push(db, dataset, await storeManifest(db, dataset, parts, saved), saved);
