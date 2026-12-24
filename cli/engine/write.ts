import { type AnyBulkWriteOperation, BSON } from "mongodb";
import { CATALOG } from "../datasets/catalog";
import { type Manifest, type StoredPart, storeParts, toManifest, toStoredPart } from "../datasets/parts";
import type { DatasetDocument } from "../datasets/store";
import type { CollectionKind, DatasetKind } from "../kinds/kind";
import { refuse } from "../output/answer";
import { lastChangeNumber, logChange, type LoggedThing, type Meta, numberOfAttempt } from "./changes";
import { type DocumentChange, documentChanges } from "./documents";
import { putAll } from "./judge";
import { byHome, type Proposal, type ProposedThing } from "./proposal";
import { DATASETS_AT, isDatasetKind, isParted, type State } from "./state";
import { addressOf } from "./things";
import { inOneTransaction } from "./transaction";

/** The database takes no document of 16 MiB, and one change is one document of the log. */
const LARGEST_CHANGE_BYTES = 15 * 1024 * 1024;

interface Storing {
  meta: Meta;
  /** Both run inside, on what the transaction reads, and refuse there what no longer holds. */
  propose(inside: State): Promise<Proposal>;
  judge(inside: State, proposal: Proposal): Promise<unknown>;
}

export async function store(state: State, proposal: Proposal, { meta, propose, judge }: Storing): Promise<number> {
  await storeNewParts(state, proposal, meta);
  const last = await lastChangeNumber(state);
  return inOneTransaction(
    state,
    async (inside) => {
      const now = await propose(inside);
      const change = await logChange(inside, now, { meta, things: await toLoggedThings(inside, now) });
      await judge(inside, now);
      for (const group of byHome(now.things)) await writeHome(inside, group, meta);
      return change;
    },
    () => numberOfAttempt(state, meta.attempt, last),
  );
}

async function toLoggedThings(state: State, proposal: Proposal): Promise<LoggedThing[]> {
  const things = await Promise.all(proposal.things.map((thing) => toLoggedThing(state, thing)));
  if (BSON.calculateObjectSize({ things }) > LARGEST_CHANGE_BYTES) throw refuse({ why: "these things are too large together for one change: open and store fewer of them at a time" });
  return things;
}

async function toLoggedThing(state: State, { kind, name, before, after, listOrder }: ProposedThing): Promise<LoggedThing> {
  const logged = { thing: addressOf({ kind, name }), before, after };
  if (isDatasetKind(kind)) {
    if (kind.slice.isList !== true) return logged;
    if (after !== null) return before === null && listOrder !== undefined ? { ...logged, listOrder } : logged;
    return { ...logged, listOrder: kind.slice.list(await state.data(kind.dataset)).map((other) => other.name) };
  }
  const hiddenFields = (await documentChanges(state, { kind, name, before, after })).flatMap((change) => (change.sign === "-" && change.hiddenFields ? [change.hiddenFields] : []));
  return hiddenFields.length === 0 ? logged : { ...logged, hiddenFields };
}

async function writeHome(state: State, things: ProposedThing[], meta: Meta): Promise<void> {
  const { kind } = things[0] as ProposedThing;
  if (isDatasetKind(kind)) return writeDataset(state, kind, { things, meta });
  const changes = (await Promise.all(things.map((thing) => documentChanges(state, thing as ProposedThing & { kind: CollectionKind })))).flat();
  return writeDocuments(state, kind, changes);
}

async function writeDataset(state: State, { dataset }: DatasetKind, { things, meta }: { things: ProposedThing[]; meta: Meta }): Promise<void> {
  const current = await state.dataset(dataset);
  const saved = {
    data: isParted(dataset) ? nextManifest(current, things) : putAll(await state.data(dataset), things),
    updatedAt: state.session.now,
    updatedBy: meta.by,
  };
  if (current === null) {
    await state.ask<unknown, DatasetDocument>(DATASETS_AT, (datasets, options) => datasets.insertOne({ _id: dataset, revision: 1, ...saved }, options));
    return;
  }
  const { revision } = current;
  const { matchedCount } = await state.ask(DATASETS_AT, (datasets, options) => datasets.updateOne({ _id: dataset as never, revision }, { $set: { ...saved, revision: revision + 1 } }, options));
  if (matchedCount !== 1) throw new Error(`the dataset ${dataset} is not the one this transaction read`);
}

function partsOf(things: readonly ProposedThing[]): StoredPart[] {
  return things.flatMap(({ kind, name, after }) => {
    if (after === null || !isDatasetKind(kind) || !isParted(kind.dataset)) return [];
    return [toStoredPart(kind.dataset, { key: name, data: after, summary: CATALOG.datasets[kind.dataset].parts?.summaryOf(after as never) })];
  });
}

/** Parts never change once stored and nobody reads one that no manifest names, so they need no place in the transaction. */
async function storeNewParts(state: State, { things }: Proposal, { by }: Meta): Promise<void> {
  for (const group of byHome(things)) {
    const { kind } = group[0] as ProposedThing;
    const parts = partsOf(group);
    if (!isDatasetKind(kind) || parts.length === 0) continue;
    const stored = await storeParts(state.database("MONGO_CONTENT_DB_NAME"), kind.dataset, parts, { by, now: state.session.now });
    if (!stored.ok) throw refuse({ why: `the part ${stored.partId} is stored with other content under the same id` });
  }
}

function nextManifest(current: DatasetDocument | null, things: readonly ProposedThing[]): Manifest {
  const changed = new Set(things.map(({ name }) => name));
  const kept = ((current?.data as Manifest | undefined)?.parts ?? []).filter(({ key }) => !changed.has(key));
  return toManifest([...kept, ...partsOf(things)]);
}

async function writeDocuments(state: State, { documents }: CollectionKind, changes: DocumentChange[]): Promise<void> {
  const operations = changes.map((change): AnyBulkWriteOperation => {
    if (change.sign === "-") return { deleteOne: { filter: { _id: change.stored._id } } };
    if (change.sign === "+") return { insertOne: { document: change.document } };
    return { replaceOne: { filter: { _id: change.stored._id }, replacement: change.document } };
  });
  const goneFirst = [...operations].sort((a, b) => Number("deleteOne" in b) - Number("deleteOne" in a));
  if (goneFirst.length === 0) return;
  const { insertedCount, matchedCount, deletedCount } = await state.ask(documents, (collection, options) => collection.bulkWrite(goneFirst, { ...options, ordered: true }));
  if (insertedCount + matchedCount + deletedCount !== operations.length) throw new Error(`${documents.collection} is not as this transaction read it`);
}

