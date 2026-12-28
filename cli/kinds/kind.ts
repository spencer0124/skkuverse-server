import type { Document, Filter } from "mongodb";
import type { z } from "zod";
import type { DatasetName } from "../datasets/catalog";
import type { IssuePath } from "../datasets/catalog-types";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type JsonObject = { [key: string]: Json };

export type Target = "production" | "development";

/** Name of the setting that holds a database's production name; development adds `_dev`. */
export type DatabaseSetting = "MONGO_BUILDING_DB_NAME" | "MONGO_CONTENT_DB_NAME" | "MONGO_DB_NAME_BUS_CAMPUS" | "MONGO_EVENTMAP_DB_NAME" | "MONGO_NOTICES_DB_NAME";

export interface World {
  readonly target: Target;
  readonly now: Date;
  /** The stored value of `<kind>/<name>`, or of a kind that is one thing, with this command's changes already in place. */
  value(address: string): Promise<Json | null>;
  /** The names of a kind's stored things, with this command's changes already in place. */
  names(kind: string): Promise<string[]>;
  documents<D extends Document>(place: { database: DatabaseSetting; collection: string }, filter: Filter<D>): Promise<D[]>;
  /**
   * `fetch`, except that a host that does not answer ends the command as FAILED. `{SEOUL_BUS_SERVICE_KEY}` in the URL
   * stands for the setting of that name, so no kind ever holds a key.
   */
  fetch(url: string, init?: { method: "HEAD" }): Promise<Response>;
}

export interface Problem {
  /** The field inside the thing; empty for the whole thing. */
  path: IssuePath;
  message: string;
}

export interface Change<V> {
  name: string;
  /** Null when the thing is not stored. */
  before: V | null;
  after: V | null;
}

export interface NamedValue<V> {
  /** The part after `<kind>/`; empty for a kind that is one thing. */
  name: string;
  value: V;
}

/** A thing to put into a dataset; null takes it out. */
export interface PutThing extends NamedValue<Json | null> {
  /** The names of the list the thing once left, in their order: it comes back to its place among those still there. */
  listOrder?: readonly string[];
}

export interface Slice {
  isWhole: boolean;
  /** The things stand in a list whose order the app follows. */
  isList?: boolean;
  /** The order of other things: it moves when they come and go. */
  isOrder?: boolean;
  /** The only names there can be, where the code fixes them. */
  names?: readonly string[];
  /** Where a value repeats its own name. */
  idPaths?: ReadonlyArray<readonly string[]>;
  list(data: Json): Array<NamedValue<Json>>;
  put(data: Json, thing: PutThing): Json;
  locate(data: Json, path: IssuePath): { name: string; path: IssuePath } | null;
  schemaOf(dataset: z.ZodType, name: string): z.ZodType;
}

/** How a kind's things sit in a collection that is no dataset: a thing is every document `filter` selects. */
export interface Documents<V, D extends Document> {
  database: DatabaseSetting;
  collection: string;
  /** The documents of one thing, or of every thing. */
  filter(name?: string): Filter<D>;
  /** The fields that tell one document from every other in the collection. */
  key: ReadonlyArray<keyof D & string>;
  nameOf(document: D): string;
  /** What the server reads each document with. */
  schema: z.ZodType;
  toValue(documents: D[], name: string): V;
  /** Two calls with one value and one `now` give equal documents. */
  toDocuments(value: V, name: string, now: Date): D[];
}

interface KindBase<V> {
  kind: string;
  /** What it is and where the app shows it, in one sentence. */
  shows: string;
  /** What `list` prints beside the name, and finds the thing by. */
  label?(value: V, name: string): string;
  /** What the app sorts the things by, lowest first, where that is not their place in the stored list. */
  rank?(value: V): number;
  /** What `edit` writes to the file, when the stored value alone is not enough to start from. */
  toFile?(stored: V | null, name: string, world: World): V | Promise<V>;
  /** What `edit` writes for a thing that is not stored yet, or null for the empty fields; only a proposal, so it is never compared for a conflict. */
  starter?(name: string, world: World): V | null | Promise<V | null>;
  /** What `edit` writes instead of the stored value when it already knows the change to propose: `apply` compares the file with what is stored. */
  draft?(stored: V | null, name: string, world: World): V | Promise<V>;
  /** What is stored for a file, when that is less than the file says; null stores nothing. */
  toStored?(file: V, name: string, world: World): V | null | Promise<V | null>;
  /** Refusals the server's own checks do not make, of whatever would be stored: by `apply`, `remove` and `undo` alike. */
  problems?(change: Change<V>, world: World): Problem[] | Promise<Problem[]>;
  /**
   * Refusals of an edit alone, for what nobody should type in now. What `undo` puts back was right, or there already,
   * when it was replaced; today or another system may say otherwise since, and a mistake could not be taken back.
   */
  editProblems?(change: Change<V>, world: World): Problem[] | Promise<Problem[]>;
  /** Why the thing can no longer be edited, or never could: `edit` and `apply` refuse with it, `check` passes over the thing. */
  closed?(name: string, now: Date): string | null;
  /** What `edit` says beside the file about the thing as it is now. */
  remarks?(stored: V | null, name: string, world: World): Problem[] | Promise<Problem[]>;
  /**
   * What is stored, or about to be, and still wrong on the screen, or still to be done by hand; the preview and `check`
   * print it and refuse nothing. `before` is what the change replaces, and undefined in `check`, which changes nothing.
   */
  warnings?(stored: V, name: string, world: World, before?: V | null): Problem[] | Promise<Problem[]>;
  /** Its texts are another system's, which leaves some of them blank. */
  isCopied?: true;
  /** A command that proves the change on the live server; it is printed for once the app shows the change. */
  proof?: string;
  /** Why the thing can never be removed. */
  alwaysThere?: string;
  /** The script that writes what `edit` opened: `<file>` stands for the file, `<folder>` for the folder of all of them. */
  madeBy?: string;
  /** A few lines that sum up a change of many fields; the preview prints them above the fields. */
  summarize?(before: V, after: V): string[];
}

export interface DatasetKind<V = Json> extends KindBase<V> {
  dataset: DatasetName;
  slice: Slice;
  /** Only where the server's schema does not spell the thing's fields out: the list its `.schema` file exports. */
  fields?: z.ZodType;
}

export interface CollectionKind<V = Json, D extends Document = Document> extends KindBase<V> {
  documents: Documents<V, D>;
  fields: z.ZodType;
}

export type Kind = DatasetKind | CollectionKind;

export const datasetKind = <V>(kind: DatasetKind<V>): Kind => kind as unknown as Kind;

export const collectionKind = <V, D extends Document>(kind: CollectionKind<V, D>): Kind => kind as unknown as Kind;
