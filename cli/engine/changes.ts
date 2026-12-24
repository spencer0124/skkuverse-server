import type { Document, Filter } from "mongodb";
import { KINDS } from "../kinds";
import type { Json, Target } from "../kinds/kind";
import type { LoggedChange } from "../output/answer";
import { isSame, thingDifferences } from "./diff";
import { type Proposal, toThingChange } from "./proposal";
import { isDatasetKind, type Place, type State } from "./state";
import { addressOf, type Thing, thingIfKnown } from "./things";

const LOG: Place = { database: "MONGO_CONTENT_DB_NAME", collection: "data_changes" };

export interface LoggedThing {
  thing: string;
  before: Json | null;
  after: Json | null;
  /** The names of the list the thing left, in their order, so that an undo finds its place again. */
  among?: string[];
  /** Fields of its deleted documents that the thing's value does not hold, so that an undo brings them back too. */
  unshown?: UnshownFields[];
}

export interface UnshownFields {
  key: Json[];
  fields: Document;
}

export interface ChangeDocument {
  _id: number;
  /** Made before the first try to store, to find out whether a try whose answer was lost got through. */
  attempt: string;
  at: Date;
  by: string;
  task: string;
  note: string;
  target: Target;
  release: string | null;
  undoes?: number;
  things: LoggedThing[];
}

export type Meta = Pick<ChangeDocument, "attempt" | "by" | "task" | "note">;

export async function lastChangeNumber(state: State): Promise<number> {
  const [last] = await state.find<ChangeDocument>(LOG, {}, { projection: { _id: 1 }, sort: { _id: -1 }, limit: 1 });
  return last?._id ?? 0;
}

/** Takes the next number. Two changes stored at once would both take the same one, so the database lets only one of them through. */
export async function logChange(state: State, { undoes }: Proposal, { meta, things }: { meta: Meta; things: LoggedThing[] }): Promise<number> {
  const { now, target, release } = state.session;
  const change: ChangeDocument = { _id: (await lastChangeNumber(state)) + 1, at: now, ...meta, target, release: release?.tag ?? null, ...(undoes !== undefined && { undoes }), things };
  await state.ask<unknown, ChangeDocument>(LOG, (changes, options) => changes.insertOne(change, options));
  return change._id;
}

export async function numberOfAttempt(state: State, attempt: string, after: number): Promise<number | null> {
  const [found] = await state.find<ChangeDocument>(LOG, { _id: { $gt: after }, attempt }, { projection: { _id: 1 } });
  return found?._id ?? null;
}

export async function readChange(state: State, change: number): Promise<ChangeDocument | null> {
  return (await state.find<ChangeDocument>(LOG, { _id: change }))[0] ?? null;
}

export const listChanges = (state: State, { thing, limit }: { thing?: Thing; limit: number }): Promise<ChangeDocument[]> =>
  state.find<ChangeDocument>(LOG, thing === undefined ? {} : touching(thing), { sort: { _id: -1 }, limit });

/** Who changed a thing after a change, newest first, and whether something else did after the newest of them. */
export async function changedSince(state: State, thing: Thing, after: number): Promise<{ changes: ChangeDocument[]; isByOthersToo: boolean }> {
  const changes = await state.find<ChangeDocument>(LOG, { $and: [{ _id: { $gt: after } }, touching(thing)] }, { sort: { _id: -1 } });
  const [newest] = changes;
  const left = newest?.things.find((each) => each.thing === addressOf(thing));
  return { changes, isByOthersToo: newest === undefined || (left !== undefined && !isSame(left.after, await state.read(thing.kind, thing.name))) };
}

/** Newest first. */
export const laterChangesNaming = (state: State, addresses: readonly string[], after: number): Promise<ChangeDocument[]> =>
  state.find<ChangeDocument>(LOG, { _id: { $gt: after }, "things.thing": { $in: [...addresses] } }, { sort: { _id: -1 } });

/** The changes that touched a thing: those that name it and, for the order of a list, those that added to the list or took from it. */
function touching({ kind, name }: Thing): Filter<ChangeDocument> {
  const named = { "things.thing": addressOf({ kind, name }) };
  if (!isDatasetKind(kind) || kind.slice.isOrder !== true) return named;
  const listed = KINDS.filter((other) => other !== kind && isDatasetKind(other) && other.dataset === kind.dataset).map((other) => other.kind);
  const cameOrWent = { things: { $elemMatch: { thing: { $regex: `^(?:${listed.join("|")})/` }, $or: [{ before: null }, { after: null }] } } };
  return { $or: [named, cameOrWent] };
}

export async function toLoggedChange(state: State, { _id: change, at, by, task, note, undoes, things }: ChangeDocument): Promise<LoggedChange> {
  const [undoing] = await state.find<ChangeDocument>(LOG, { undoes: change }, { projection: { _id: 1 }, sort: { _id: -1 }, limit: 1 });
  return {
    change,
    at: at.toISOString(),
    by,
    task,
    note,
    ...(undoes !== undefined && { undoes }),
    ...(undoing !== undefined && { undoneBy: undoing._id }),
    things: things.map(({ thing, before, after }) => {
      const known = thingIfKnown(thing);
      return known === null ? { thing, before, after, differences: thingDifferences(before, after) } : toThingChange({ ...known, before, after });
    }),
  };
}
