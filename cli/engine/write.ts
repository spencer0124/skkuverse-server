import type { Document } from "mongodb";
import { CATALOG } from "../datasets/catalog";
import { type Manifest, storeParts, toManifest, toStoredPart } from "../datasets/parts";
import { DATASETS, type DatasetDocument, isDuplicateKey } from "../datasets/store";
import type { CollectionKind, DatasetKind, Json } from "../kinds/kind";
import { refuse, Stop } from "../output/answer";
import { deniedStop, InterruptedWrite } from "../output/failure";
import { closeChange, laterChanges, type Meta, openChange, pause, toLoggedChange } from "./changes";
import { judge, putAll } from "./judge";
import { byHome, isSameValue, type Proposal, type ProposedThing } from "./proposal";
import { isDatasetKind, isParted, type State } from "./state";
import { addressOf } from "./things";

const WRITE_ATTEMPTS = 100;
const RETRY_PAUSE_MS = 50;

interface Write {
  proposal: Proposal;
  change: number;
  meta: Meta;
}

/** Writes the log entry, then the data home by home, then marks the entry stored. Returns the change's number. */
export async function store(state: State, proposal: Proposal, meta: Meta): Promise<number> {
  const change = await openChange(state, proposal, meta);
  let homesWritten = 0;
  try {
    for (const things of byHome(proposal.things)) {
      await writeHome(state, things, { proposal, change, meta });
      homesWritten += 1;
    }
    await closeChange(state, change, "stored");
    return change;
  } catch (thrown) {
    const denied = deniedStop(thrown);
    const error = denied === null ? thrown : new Stop(denied);
    if (!(error instanceof Stop)) throw new InterruptedWrite(change, error);
    if (homesWritten > 0) throw new Stop({ ...error.details, why: `change ${change} stopped on the way: ${error.details.why}`, wrote: "some" });
    await closeChange(state, change, "refused");
    throw error;
  }
}

function writeHome(state: State, things: ProposedThing[], write: Write): Promise<void> {
  const kind = things[0]?.kind;
  if (kind === undefined) return Promise.resolve();
  return isDatasetKind(kind) ? writeDataset(state, things, write) : writeDocuments(state, things, write);
}

/** Someone else may store another thing of the same document first: then read it again, put these things in, judge again. */
async function writeDataset(first: State, things: ProposedThing[], write: Write): Promise<void> {
  const { dataset } = (things[0] as ProposedThing).kind as DatasetKind;
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
    const state = attempt === 0 ? first : first.reread();
    if (attempt > 0) {
      await refuseIfMoved(state, things, write);
      const { problems } = await judge(state, write.proposal);
      if (problems.length > 0) throw refuse({ why: "another change was stored meanwhile, and with it this one breaks a rule", problems });
    }
    const current = await state.dataset(dataset);
    const data = isParted(dataset) ? await nextManifest(state, things, write) : putAll(await state.data(dataset), things);
    if (await replaceDataset(state, { id: dataset, current, data, meta: write.meta })) return;
    await pause(RETRY_PAUSE_MS * Math.min(attempt + 1, 10));
  }
  throw new Stop({ answer: "failed", why: `other changes to the same document kept coming first, ${WRITE_ATTEMPTS} times` });
}

async function replaceDataset(state: State, { id, current, data, meta }: { id: string; current: DatasetDocument | null; data: unknown; meta: Meta }): Promise<boolean> {
  const datasets = state.database("MONGO_CONTENT_DB_NAME").collection<DatasetDocument>(DATASETS);
  const saved = { data, updatedAt: state.session.now, updatedBy: meta.by };
  if (current === null) {
    try {
      await datasets.insertOne({ _id: id, revision: 1, ...saved });
      return true;
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
  }
  const { matchedCount } = await datasets.updateOne({ _id: id, revision: current.revision }, { $set: { revision: current.revision + 1, ...saved } });
  return matchedCount === 1;
}

/** Old parts stay: an undo may name them again. */
async function nextManifest(state: State, things: readonly ProposedThing[], { meta }: Write): Promise<Manifest> {
  const { dataset } = (things[0] as ProposedThing).kind as DatasetKind;
  const summaryOf = CATALOG.datasets[dataset].parts?.summaryOf;
  const parts = things.flatMap(({ name, after }) => (after === null ? [] : [toStoredPart(dataset, { key: name, data: after, summary: summaryOf?.(after as never) })]));
  const stored = await storeParts(state.database("MONGO_CONTENT_DB_NAME"), dataset, parts, { by: meta.by, now: state.session.now });
  if (!stored.ok) throw refuse({ why: `the part ${stored.partId} is stored with other content under the same id` });
  const changed = new Set(things.map(({ name }) => name));
  const kept = ((await state.dataset(dataset))?.data as Manifest | undefined)?.parts.filter(({ key }) => !changed.has(key)) ?? [];
  return toManifest([...kept, ...parts]);
}

async function refuseIfMoved(state: State, things: readonly ProposedThing[], { change }: Write): Promise<void> {
  for (const thing of things) {
    if (isSameValue(await state.read(thing.kind, thing.name), thing.before)) continue;
    const address = addressOf(thing);
    const [later] = (await laterChanges(state, [address], 0)).filter(({ _id }) => _id !== change);
    throw refuse({
      things: [address],
      why: later === undefined ? "something else changed it at the same moment" : `change ${later._id} replaced it at the same moment`,
      ...(later !== undefined && { changes: [await toLoggedChange(state, later)] }),
    });
  }
}

/** The stored document, byte for byte as it was read. */
const unchanged = (stored: Document): Document => ({ _id: stored._id, $expr: { $eq: ["$$ROOT", { $literal: stored }] } });

async function writeDocuments(state: State, things: ProposedThing[], write: Write): Promise<void> {
  const current = state.reread();
  await refuseIfMoved(current, things, write);
  for (const thing of things) await writeThingDocuments(current, thing);
}

async function writeThingDocuments(state: State, { kind, name, before, after }: ProposedThing): Promise<void> {
  const { documents } = kind as CollectionKind;
  const collection = state.database(documents.database).collection(documents.collection);
  const keyOf = (document: Document): string => JSON.stringify(documents.key.map((field) => document[field]));
  const byKey = (list: Document[]): Map<string, Document> => new Map(list.map((document) => [keyOf(document), document]));
  const toDocuments = (value: Json | null): Map<string, Document> => byKey(value === null ? [] : documents.toDocuments(value, name, state.session.now));
  const stored = byKey(await state.documents(documents, documents.filter(name)));
  const [old, wanted] = [toDocuments(before), toDocuments(after)];
  const moved = (): Stop => refuse({ things: [addressOf({ kind, name })], why: "something else changed it at the same moment" });

  for (const [key, document] of wanted) {
    const existing = stored.get(key);
    if (existing === undefined) {
      await collection.insertOne({ ...document }).catch((error: unknown) => {
        throw isDuplicateKey(error) ? moved() : error;
      });
    } else if (!isSameValue(old.get(key) as never, document as never)) {
      const { matchedCount } = await collection.replaceOne(unchanged(existing), { ...document, _id: existing._id });
      if (matchedCount === 0) throw moved();
    }
  }
  for (const [key, existing] of stored) {
    if (wanted.has(key)) continue;
    const { deletedCount } = await collection.deleteOne(unchanged(existing));
    if (deletedCount === 0) throw moved();
  }
}
