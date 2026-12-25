import { isDeepStrictEqual } from "node:util";
import type { Document } from "mongodb";
import { z } from "zod";
import type { CollectionKind, Json } from "../kinds/kind";
import { coreOf } from "../kinds/slices";
import type { Difference } from "../output/answer";
import type { HiddenFields } from "./changes";
import { differencesOf } from "./diff";
import type { ProposedThing } from "./proposal";
import { asJson, isDatasetKind, type State } from "./state";

interface Hidden {
  /** What the document loses or gets back that the thing's value does not tell. */
  untold: Difference[];
  /** Kept in the log, for an undo to bring back. */
  hiddenFields?: HiddenFields;
}

export type DocumentChange = Hidden & ({ sign: "+"; document: Document } | { sign: "~"; stored: Document; document: Document } | { sign: "-"; stored: Document });

export const keyOf = ({ documents }: CollectionKind, document: Document): Json[] => documents.key.map((field) => document[field] as Json);

const keyText = (kind: CollectionKind, document: Document): string => JSON.stringify(keyOf(kind, document));

export const documentName = (kind: CollectionKind, document: Document): string => keyOf(kind, document).join(" ");

function schemaFields(schema: z.ZodType): string[] {
  const core = coreOf(schema);
  if (core instanceof z.ZodUnion) return core.options.flatMap((option) => schemaFields(option as z.ZodType));
  return core instanceof z.ZodObject ? Object.keys(core.shape) : [];
}

const fieldsWhere = (document: Document, isWanted: (field: string, value: unknown) => boolean): Document => Object.fromEntries(Object.entries(document).filter(([field, value]) => isWanted(field, value)));

/** The fields a kind fills in from the clock, which say nothing about the thing. */
function clockFields(at: (now: Date) => Document[], now: Date): Set<string> {
  const [one, other] = [at(now), at(new Date(now.getTime() + 1))];
  return new Set(one.flatMap((document, i) => Object.keys(document).filter((field) => !isDeepStrictEqual(document[field], other[i]?.[field]))));
}

function differencesInFields(kind: CollectionKind, document: Document, [before, after]: [Document, Document]): Difference[] {
  const found = differencesOf(asJson(before as Json), asJson(after as Json));
  return found.map((difference) => ({ ...difference, path: `stored document ${documentName(kind, document)}: ${difference.path}` }));
}

export async function documentChanges(state: State, { kind: anyKind, name, before, after, hiddenFields = [] }: ProposedThing): Promise<DocumentChange[]> {
  const kind = anyKind as CollectionKind;
  const { documents } = kind;
  const { now } = state.session;
  const listOf = (value: Json | null) => (at: Date): Document[] => (value === null ? [] : documents.toDocuments(value, name, at));
  const byKey = (list: Document[]): Map<string, Document> => new Map(list.map((document) => [keyText(kind, document), document]));
  const stored = byKey(await state.documents(documents, documents.filter(name)));
  const [old, wanted] = [byKey(listOf(before)(now)), byKey(listOf(after)(now))];
  const known = new Set(["_id", ...schemaFields(documents.schema), ...[...old.values(), ...wanted.values()].flatMap(Object.keys)]);
  const byItself = new Set([...clockFields(listOf(before), now), ...clockFields(listOf(after), now), ...(documents.key.includes("_id") ? [] : ["_id"])]);
  const broughtBack = new Map(hiddenFields.map(({ key, fields }) => [JSON.stringify(key), fields]));

  const losing = (key: string, document: Document, written: Document): Hidden => {
    const told = old.get(key) ?? {};
    const fields = fieldsWhere(document, (field, value) => !byItself.has(field) && !isDeepStrictEqual(told[field], value) && !isDeepStrictEqual(written[field], value));
    const untold = differencesInFields(kind, document, [fields, fieldsWhere(told, (field) => field in fields)]);
    return { untold, ...(Object.keys(fields).length > 0 && { hiddenFields: { key: keyOf(kind, document), fields } }) };
  };
  const gaining = (key: string, document: Document): Difference[] => {
    const fields = broughtBack.get(key) ?? {};
    return differencesInFields(kind, document, [fieldsWhere(document, (field) => field in fields), fields]);
  };

  return [
    ...[...wanted].flatMap(([key, document]): DocumentChange[] => {
      const existing = stored.get(key);
      const brought = broughtBack.get(key);
      if (existing === undefined) return [{ sign: "+", document: { ...brought, ...document, ...brought }, untold: gaining(key, document) }];
      if (isDeepStrictEqual(old.get(key), document)) return [];
      const written = { ...fieldsWhere(existing, (field) => !known.has(field)), ...document, ...brought, _id: existing._id };
      const { untold, ...hidden } = losing(key, existing, written);
      return [{ sign: "~", stored: existing, document: written, untold: [...untold, ...gaining(key, document)], ...hidden }];
    }),
    ...[...stored].filter(([key]) => !wanted.has(key)).map(([key, document]): DocumentChange => ({ sign: "-", stored: document, ...losing(key, document, {}) })),
  ];
}

export async function untoldDifferences(state: State, thing: ProposedThing): Promise<Difference[]> {
  return isDatasetKind(thing.kind) ? [] : (await documentChanges(state, thing)).flatMap(({ untold }) => untold);
}

/** The documents as they are once the changes are written. */
export function withChanges(stored: readonly Document[], changes: readonly DocumentChange[]): Document[] {
  const changeOf = ({ _id }: Document): DocumentChange | undefined => changes.find((change) => change.sign !== "+" && isDeepStrictEqual(change.stored._id, _id));
  const left = stored.flatMap((document) => {
    const change = changeOf(document);
    if (change === undefined) return [document];
    return change.sign === "~" ? [change.document] : [];
  });
  return [...left, ...changes.flatMap((change) => (change.sign === "+" ? [change.document] : []))];
}
