import type { Collection } from "mongodb";
import { isDuplicateKey } from "../datasets/store";
import type { Json, Target } from "../kinds/kind";
import type { LoggedChange } from "../output/answer";
import { thingDifferences } from "./diff";
import { isSameValue, type Proposal, toThingChange } from "./proposal";
import type { State } from "./state";
import { addressOf, thingIfKnown } from "./things";

const COLLECTION = "data_changes";
const NUMBER_ATTEMPTS = 200;
const RETRY_PAUSE_MS = 20;

/** One change: written before the data, so that a write that stops on the way is on record. Never deleted. */
export interface ChangeDocument {
  _id: number;
  /** `refused`: another change came first, and nothing was stored. */
  state: "writing" | "stored" | "refused";
  at: Date;
  by: string;
  task: string;
  note: string;
  target: Target;
  /** The release whose rules judged it; null for a checkout's own. */
  release: string | null;
  undoes?: number;
  things: Array<{ thing: string; before: Json | null; after: Json | null }>;
}

export type Meta = Pick<ChangeDocument, "by" | "task" | "note">;

const changesOf = (state: State): Collection<ChangeDocument> => state.database("MONGO_CONTENT_DB_NAME").collection<ChangeDocument>(COLLECTION);

export const pause = (longestMs: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, Math.random() * longestMs));

export async function lastChangeNumber(state: State): Promise<number> {
  const last = await changesOf(state).find({}, { projection: { _id: 1 } }).sort({ _id: -1 }).limit(1).next();
  return last?._id ?? 0;
}

/** Takes the next free number; two writers that want the same one meet at the unique `_id`, and the later one moves on. */
export async function openChange(state: State, proposal: Proposal, meta: Meta): Promise<number> {
  const { session } = state;
  const draft = {
    state: "writing" as const,
    at: session.now,
    ...meta,
    target: session.target,
    release: session.release?.tag ?? null,
    ...(proposal.undoes !== undefined && { undoes: proposal.undoes }),
    things: proposal.things.map((thing) => ({ thing: addressOf(thing), before: thing.before, after: thing.after })),
  };
  for (let attempt = 1; ; attempt += 1) {
    const number = (await lastChangeNumber(state)) + 1;
    try {
      await changesOf(state).insertOne({ _id: number, ...draft });
      return number;
    } catch (error) {
      if (!isDuplicateKey(error) || attempt >= NUMBER_ATTEMPTS) throw error;
      await pause(RETRY_PAUSE_MS);
    }
  }
}

export async function closeChange(state: State, change: number, as: "stored" | "refused"): Promise<void> {
  await changesOf(state).updateOne({ _id: change }, { $set: { state: as } });
}

export async function readChange(state: State, change: number): Promise<ChangeDocument | null> {
  return (await changesOf(state).findOne({ _id: change })) as ChangeDocument | null;
}

/** Newest first. */
export async function listChanges(state: State, { thing, after = 0, limit }: { thing?: string; after?: number; limit: number }): Promise<ChangeDocument[]> {
  const filter = { _id: { $gt: after }, ...(thing !== undefined && { "things.thing": thing }) };
  return (await changesOf(state).find(filter).sort({ _id: -1 }).limit(limit).toArray()) as ChangeDocument[];
}

/** The changes to these things after a number, that reached the data. */
export async function laterChanges(state: State, things: readonly string[], after: number): Promise<ChangeDocument[]> {
  const filter = { _id: { $gt: after }, state: { $ne: "refused" as const }, "things.thing": { $in: [...things] } };
  return (await changesOf(state).find(filter).sort({ _id: -1 }).toArray()) as ChangeDocument[];
}

/** What a thing was right after a change: what the next change to it found, or what is stored now. */
async function valueAfter(state: State, thing: string, change: number): Promise<Json | null> {
  const next = await changesOf(state)
    .find({ _id: { $gt: change }, state: { $ne: "refused" }, "things.thing": thing })
    .sort({ _id: 1 })
    .limit(1)
    .next();
  if (next !== null) return next.things.find((each) => each.thing === thing)?.before ?? null;
  const known = thingIfKnown(thing);
  return known === null ? null : state.read(known.kind, known.name);
}

/** Says of a write that never reported its end how much of it reached the data. */
export async function toLoggedChange(state: State, document: ChangeDocument): Promise<LoggedChange> {
  const { _id: change, at, by, task, note, undoes } = document;
  const things = await Promise.all(
    document.things.map(async ({ thing, before, after }) => {
      const known = thingIfKnown(thing);
      const told = known === null ? { thing, before, after, differences: thingDifferences(before, after) } : toThingChange({ ...known, before, after });
      const isStored = document.state === "stored" || (document.state === "writing" && isSameValue(await valueAfter(state, thing, change), after));
      return { ...told, isStored };
    }),
  );
  const undoneBy = (await changesOf(state).find({ undoes: change, state: { $ne: "refused" } }, { projection: { _id: 1 } }).sort({ _id: -1 }).limit(1).next())?._id;
  return {
    change,
    at: at.toISOString(),
    by,
    task,
    note,
    ...(undoes !== undefined && { undoes }),
    ...(undoneBy !== undefined && { undoneBy }),
    state: outcomeOf(document, things),
    things,
  };
}

function outcomeOf({ state }: ChangeDocument, things: ReadonlyArray<{ isStored: boolean }>): LoggedChange["state"] {
  if (state !== "writing") return state;
  const stored = things.filter(({ isStored }) => isStored).length;
  if (stored === things.length) return "stored";
  return stored === 0 ? "unfinished" : "partly";
}
