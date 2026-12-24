import { z } from "zod";
import type { IssuePath } from "../datasets/catalog-types";
import type { Json, JsonObject, Slice } from "./kind";

type Where = readonly string[];

const isObject = (value: Json | undefined): value is JsonObject => value !== null && typeof value === "object" && !Array.isArray(value);

function getAt(data: Json, [key, ...rest]: Where): Json | undefined {
  if (key === undefined) return data;
  const child = isObject(data) ? data[key] : undefined;
  return child === undefined ? undefined : getAt(child, rest);
}

function setAt(data: Json, [key, ...rest]: Where, value: Json | undefined): Json {
  if (key === undefined) return value ?? null;
  const { [key]: child = {}, ...others } = isObject(data) ? data : {};
  if (rest.length === 0 && value === undefined) return others;
  const next = setAt(child, rest, value);
  return isObject(data) && key in data ? Object.fromEntries(Object.entries(data).map(([each, old]) => [each, each === key ? next : old])) : { ...others, [key]: next };
}

function restOf(where: Where, path: IssuePath): IssuePath | null {
  return where.every((key, i) => path[i] === key) ? path.slice(where.length) : null;
}

/** The schema inside `optional()`, a pipe or a wrapper: the one that says what the file may hold. */
export function coreOf(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodPipe) return coreOf((schema.def.in instanceof z.ZodTransform ? schema.def.out : schema.def.in) as z.ZodType);
  const inner = (schema.def as { innerType?: z.ZodType }).innerType;
  return inner === undefined ? schema : coreOf(inner);
}

export function schemaAt(schema: z.ZodType, [key, ...rest]: Where): z.ZodType {
  const core = coreOf(schema);
  if (key === undefined) return core;
  if (core instanceof z.ZodRecord) return schemaAt(core.valueType as z.ZodType, rest);
  const child = core instanceof z.ZodObject ? (core.shape as Record<string, z.ZodType>)[key] : undefined;
  if (child === undefined) throw new Error(`the dataset's schema has no "${key}"`);
  return schemaAt(child, rest);
}

export function itemOf(schema: z.ZodType): z.ZodType {
  const core = coreOf(schema);
  if (!(core instanceof z.ZodArray)) throw new Error("the dataset's schema holds no list there");
  return coreOf(core.element as z.ZodType);
}

/** The value at `where`, or the whole dataset, as one thing. */
export function whole(...where: string[]): Slice {
  return {
    isWhole: true,
    list: (data) => {
      const value = getAt(data, where);
      return value === undefined || value === null ? [] : [{ name: "", value }];
    },
    put: (data, { value }) => setAt(data, where, value ?? undefined),
    locate: (_data, path) => {
      const rest = restOf(where, path);
      return rest && { name: "", path: rest };
    },
    schemaOf: (dataset) => schemaAt(dataset, where),
  };
}

/** Each entry of the list at `where` is a thing, named by its `id` field. `isOptional` drops the list with its last entry. */
export function itemsIn(where: Where, { id = "id", isOptional = false } = {}): Slice {
  const itemsOf = (data: Json): JsonObject[] => (getAt(data, where) ?? []) as JsonObject[];
  return {
    isWhole: false,
    idPaths: [[id]],
    list: (data) => itemsOf(data).map((value) => ({ name: String(value[id]), value })),
    put: (data, { name, value }) => {
      const items = itemsOf(data);
      const at = items.findIndex((item) => item[id] === name);
      const next = value === null ? items.filter((_, i) => i !== at) : at === -1 ? [...items, value] : items.map((item, i) => (i === at ? value : item));
      return setAt(data, where, isOptional && next.length === 0 ? undefined : next);
    },
    locate: (data, path) => {
      const [index, ...rest] = restOf(where, path) ?? [];
      const item = typeof index === "number" ? itemsOf(data)[index] : undefined;
      return item === undefined ? null : { name: String(item[id]), path: rest };
    },
    schemaOf: (dataset) => itemOf(schemaAt(dataset, where)),
  };
}

/** Each key of the object at `where` is a thing's name. `isOptional` drops the object with its last key. */
export function keysOf(where: Where, { isOptional = false, names }: { isOptional?: boolean; names?: readonly string[] } = {}): Slice {
  const entriesOf = (data: Json): JsonObject => (getAt(data, where) ?? {}) as JsonObject;
  return {
    isWhole: false,
    ...(names !== undefined && { names }),
    list: (data) => Object.entries(entriesOf(data)).map(([name, value]) => ({ name, value })),
    put: (data, { name, value }) => {
      const next = setAt(entriesOf(data), [name], value ?? undefined);
      return setAt(data, where, isOptional && Object.keys(next as JsonObject).length === 0 ? undefined : next);
    },
    locate: (_data, path) => {
      const [name, ...rest] = restOf(where, path) ?? [];
      return name === undefined ? null : { name: String(name), path: rest };
    },
    schemaOf: (dataset, name) => schemaAt(dataset, [...where, name]),
  };
}

/** The order of the list at `where`, as the ids of its entries. */
export function orderOf(where: Where, id = "id"): Slice {
  const itemsOf = (data: Json): JsonObject[] => (getAt(data, where) ?? []) as JsonObject[];
  return {
    isWhole: true,
    isOrder: true,
    list: (data) => (itemsOf(data).length === 0 ? [] : [{ name: "", value: itemsOf(data).map((item) => item[id] ?? null) }]),
    put: (data, { value }) => {
      const ids = (value ?? []) as Json[];
      const rankOf = (item: JsonObject): number => (ids.includes(item[id] ?? null) ? ids.indexOf(item[id] ?? null) : ids.length);
      const next = [...itemsOf(data)].sort((a, b) => rankOf(a) - rankOf(b));
      return setAt(data, where, next);
    },
    locate: () => null,
    schemaOf: () => z.array(z.string()),
  };
}
