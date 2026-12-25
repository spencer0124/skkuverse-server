import type { Document } from "mongodb";
import type { Json, JsonObject, World } from "../../../cli/kinds/kind";

export interface Known {
  now?: string;
  /** Stored values by address. */
  values?: Record<string, unknown>;
  /** Stored documents by collection. */
  documents?: Record<string, readonly unknown[]>;
  /** What each URL answers. */
  answers?: Record<string, unknown>;
}

const isWanted = (document: Document, filter: Document): boolean =>
  Object.entries(filter).every(([key, wanted]) => (typeof wanted === "object" && wanted !== null ? ((wanted as { $in?: unknown[] }).$in?.includes(document[key]) ?? true) : document[key] === wanted));

export function kindWorld({ now = "2026-12-24T16:30:00Z", values = {}, documents = {}, answers = {} }: Known = {}): World {
  return {
    target: "production",
    now: new Date(now),
    value: (address) => Promise.resolve((values[address] ?? null) as Json | null),
    names: (kind) => Promise.resolve(Object.keys(values).flatMap((address) => (address.startsWith(`${kind}/`) ? [address.slice(kind.length + 1)] : []))),
    documents: <D extends Document>({ collection }: { collection: string }, filter: Document) => Promise.resolve((documents[collection] ?? []).filter((each) => isWanted(each as Document, filter)) as unknown as D[]),
    fetch: (url) => (url in answers ? Promise.resolve(new Response(JSON.stringify(answers[url]), { headers: { "content-type": "application/json" } })) : Promise.reject(new Error(`nothing is known of ${url}`))),
  };
}

export const said = (problems: ReadonlyArray<{ path: readonly PropertyKey[]; message: string }>): string[] => problems.map(({ path, message }) => `${path.join(".")}: ${message}`);

export type AnyValue = JsonObject & Record<string, any>;

/** Not `structuredClone`: Jest runs it in another realm, whose objects no strict comparison takes for the same. */
export const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
