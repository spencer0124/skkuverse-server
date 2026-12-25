import type { Db, Document } from "mongodb";

export const DATASETS = "datasets";
const REVISIONS = "dataset_revisions";
export const RETAINED_REVISIONS = 50;
const DUPLICATE_KEY = 11000;

export interface DatasetDocument extends Document {
  _id: string;
  revision: number;
  data: unknown;
  updatedAt: Date;
  updatedBy: string;
}

export interface RevisionEntry extends Document {
  _id: string;
  dataset: string;
  revision: number;
  data: unknown;
  savedAt: Date;
  savedBy: string;
  command: string;
  note?: string;
  rolledBackTo?: number;
  copiedFrom?: { database: string; revision: number };
}

export type Current = Pick<DatasetDocument, "revision" | "updatedBy" | "updatedAt">;

export interface Author {
  by: string;
  now: Date;
  note?: string;
}

interface WriteMeta extends Author {
  baseRevision: number | null;
  command: string;
  rolledBackTo?: number;
  copiedFrom?: { database: string; revision: number };
}

export type WriteResult =
  | { ok: true; revision: number }
  | { ok: false; reason: "exists" | "conflict"; current: Current }
  | { ok: false; reason: "missing" };

export type ReadRevision = { ok: true; entry: RevisionEntry } | { ok: false; reason: "pruned"; oldestKept: number } | { ok: false; reason: "no-revision" };

const entryId = (dataset: string, revision: number): string => `${dataset}@${revision}`;

const datasetsOf = (db: Db) => db.collection<DatasetDocument>(DATASETS);
const revisionsOf = (db: Db) => db.collection<RevisionEntry>(REVISIONS);

function currentOf(doc: DatasetDocument): Current {
  return { revision: doc.revision, updatedBy: doc.updatedBy, updatedAt: doc.updatedAt };
}

export const isDuplicateKey = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === DUPLICATE_KEY;

export async function readDataset(db: Db, dataset: string): Promise<DatasetDocument | null> {
  return (await datasetsOf(db).findOne({ _id: dataset })) as DatasetDocument | null;
}

async function writeEntry(db: Db, { dataset, revision, data }: Pick<RevisionEntry, "dataset" | "revision" | "data">, meta: WriteMeta): Promise<void> {
  const entry: RevisionEntry = {
    _id: entryId(dataset, revision),
    dataset,
    revision,
    data,
    savedAt: meta.now,
    savedBy: meta.by,
    command: meta.command,
    ...(meta.note !== undefined && { note: meta.note }),
    ...(meta.rolledBackTo !== undefined && { rolledBackTo: meta.rolledBackTo }),
    ...(meta.copiedFrom !== undefined && { copiedFrom: meta.copiedFrom }),
  };
  const revisions = revisionsOf(db);
  await revisions.createIndex({ dataset: 1, revision: -1 });
  await revisions.replaceOne({ _id: entry._id }, entry, { upsert: true });
  await revisions.deleteMany({ dataset, revision: { $lte: revision - RETAINED_REVISIONS } });
}

async function insertFirst(db: Db, dataset: string, data: unknown, meta: WriteMeta): Promise<WriteResult> {
  try {
    await datasetsOf(db).insertOne({ _id: dataset, revision: 1, data, updatedAt: meta.now, updatedBy: meta.by });
  } catch (err) {
    const current = isDuplicateKey(err) ? await readDataset(db, dataset) : null;
    if (current === null) throw err;
    return { ok: false, reason: "exists", current: currentOf(current) };
  }
  await writeEntry(db, { dataset, revision: 1, data }, meta);
  return { ok: true, revision: 1 };
}

async function updateFrom(db: Db, dataset: string, data: unknown, meta: WriteMeta & { baseRevision: number }): Promise<WriteResult> {
  const revision = meta.baseRevision + 1;
  const result = await datasetsOf(db).updateOne(
    { _id: dataset, revision: meta.baseRevision },
    { $set: { data, revision, updatedAt: meta.now, updatedBy: meta.by } },
  );
  if (result.matchedCount === 0) {
    const current = await readDataset(db, dataset);
    return current === null ? { ok: false, reason: "missing" } : { ok: false, reason: "conflict", current: currentOf(current) };
  }
  await writeEntry(db, { dataset, revision, data }, meta);
  return { ok: true, revision };
}

function write(db: Db, dataset: string, data: unknown, meta: WriteMeta): Promise<WriteResult> {
  const { baseRevision } = meta;
  return baseRevision === null ? insertFirst(db, dataset, data, meta) : updateFrom(db, dataset, data, { ...meta, baseRevision });
}

export function create(db: Db, dataset: string, data: unknown, { by, now, note }: Author): Promise<WriteResult> {
  return write(db, dataset, data, { baseRevision: null, by, now, note, command: "create" });
}

export function push(db: Db, dataset: string, data: unknown, { baseRevision, by, now, note }: Author & { baseRevision: number }): Promise<WriteResult> {
  return write(db, dataset, data, { baseRevision, by, now, note, command: "push" });
}

export async function readRevision(db: Db, dataset: string, revision: number): Promise<ReadRevision> {
  const revisions = revisionsOf(db);
  const entry = (await revisions.findOne({ _id: entryId(dataset, revision) })) as RevisionEntry | null;
  if (entry !== null) return { ok: true, entry };
  const oldest = await revisions.find({ dataset }).sort({ revision: 1 }).limit(1).next();
  return oldest !== null && revision < oldest.revision
    ? { ok: false, reason: "pruned", oldestKept: oldest.revision }
    : { ok: false, reason: "no-revision" };
}

export async function rollback(
  db: Db,
  dataset: string,
  to: number,
  { baseRevision, by, now, note }: Author & { baseRevision: number },
): Promise<WriteResult | Extract<ReadRevision, { ok: false }>> {
  const found = await readRevision(db, dataset, to);
  if (!found.ok) return found;
  return write(db, dataset, found.entry.data, { baseRevision, by, now, note, command: "rollback", rolledBackTo: to });
}

export async function copy(
  source: Db,
  target: Db,
  dataset: string,
  { sourceRevision, baseRevision, by, now, note }: Author & { sourceRevision: number; baseRevision: number | null },
): Promise<WriteResult | { ok: false; reason: "source-moved"; checked: number; current: Current }> {
  const from = await readDataset(source, dataset);
  if (from === null) return { ok: false, reason: "missing" };
  if (from.revision !== sourceRevision) return { ok: false, reason: "source-moved", checked: sourceRevision, current: currentOf(from) };
  const copiedFrom = { database: source.databaseName, revision: from.revision };
  return write(target, dataset, from.data, { baseRevision, by, now, note, command: "copy-prod-to-dev", copiedFrom });
}

export async function repair(db: Db, dataset: string): Promise<{ repaired: false } | { repaired: true; revision: number }> {
  const current = await readDataset(db, dataset);
  if (current === null) return { repaired: false };
  const { revision } = current;
  const entry = {
    dataset,
    revision,
    data: current.data,
    savedAt: current.updatedAt,
    savedBy: current.updatedBy,
    command: "push",
    note: "recorded by repair",
  };
  const result = await revisionsOf(db).updateOne({ _id: entryId(dataset, revision) }, { $setOnInsert: entry }, { upsert: true });
  return result.upsertedCount === 1 ? { repaired: true, revision } : { repaired: false };
}

export async function findUnrecorded(db: Db, dataset: string): Promise<number | null> {
  const current = await readDataset(db, dataset);
  if (current === null) return null;
  const entry = await revisionsOf(db).findOne({ _id: entryId(dataset, current.revision) }, { projection: { _id: 1 } });
  return entry === null ? current.revision : null;
}

export function history(db: Db, dataset: string, { limit = RETAINED_REVISIONS }: { limit?: number } = {}): Promise<RevisionEntry[]> {
  return revisionsOf(db).find({ dataset }).sort({ revision: -1 }).limit(limit).toArray() as Promise<RevisionEntry[]>;
}
