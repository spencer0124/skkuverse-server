import { isDeepStrictEqual } from "node:util";
import type { Document } from "mongodb";
import { z } from "zod";
import type { CollectionKind, Json } from "../kinds/kind";
import { coreOf } from "../kinds/slices";
import type { UnshownFields } from "./changes";
import type { State } from "./state";
import type { ProposedThing } from "./proposal";

export type DocumentChange = { sign: "+"; document: Document } | { sign: "~"; stored: Document; document: Document } | { sign: "-"; stored: Document; unshown?: UnshownFields };

export const keyOf = ({ documents }: CollectionKind, document: Document): Json[] => documents.key.map((field) => document[field] as Json);

function schemaFields(schema: z.ZodType): string[] {
  const core = coreOf(schema);
  if (core instanceof z.ZodUnion) return core.options.flatMap((option) => schemaFields(option as z.ZodType));
  return core instanceof z.ZodObject ? Object.keys(core.shape) : [];
}

/** Which documents a change of one thing adds, replaces and deletes. A field the kind does not know stays in a document that stays. */
export async function documentChanges(state: State, { kind: anyKind, name, before, after, unshown = [] }: ProposedThing): Promise<DocumentChange[]> {
  const kind = anyKind as CollectionKind;
  const { documents } = kind;
  const inText = (document: Document): string => JSON.stringify(keyOf(kind, document));
  const byKey = (list: Document[]): Map<string, Document> => new Map(list.map((document) => [inText(document), document]));
  const toDocuments = (value: Json | null): Map<string, Document> => byKey(value === null ? [] : documents.toDocuments(value, name, state.session.now));
  const stored = byKey(await state.documents(documents, documents.filter(name)));
  const [old, wanted] = [toDocuments(before), toDocuments(after)];
  const known = new Set(["_id", ...schemaFields(documents.schema), ...[...old.values(), ...wanted.values()].flatMap(Object.keys)]);
  const unknownIn = (document: Document): Document => Object.fromEntries(Object.entries(document).filter(([field]) => !known.has(field)));
  const broughtBack = new Map(unshown.map(({ key, fields }) => [JSON.stringify(key), fields]));

  return [
    ...[...wanted].flatMap(([key, document]): DocumentChange[] => {
      const existing = stored.get(key);
      if (existing === undefined) return [{ sign: "+", document: { ...broughtBack.get(key), ...document } }];
      if (isDeepStrictEqual(old.get(key), document)) return [];
      return [{ sign: "~", stored: existing, document: { ...unknownIn(existing), ...document, _id: existing._id } }];
    }),
    ...[...stored]
      .filter(([key]) => !wanted.has(key))
      .map(([, document]): DocumentChange => {
        const fields = unknownIn(document);
        return { sign: "-", stored: document, ...(Object.keys(fields).length > 0 && { unshown: { key: keyOf(kind, document), fields } }) };
      }),
  ];
}
