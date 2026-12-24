import { z } from "zod";
import { CATALOG } from "../datasets/catalog";
import type { IssuePath } from "../datasets/catalog-types";
import type { Json, JsonObject, Kind, Problem } from "./kind";
import { coreOf } from "./slices";

const EACH = "[]";
const ANY_KEY = "<name>";
const SHOWN_CHOICES = 12;

export interface Field {
  /** As `photo.original`; `items[].alt.ko` inside a list. */
  path: string;
  type: string;
  isOptional: boolean;
  description: string;
}

/** The strict schema of one thing's file. */
export function fieldsOf(kind: Kind, name: string): z.ZodType {
  if (kind.fields !== undefined) return kind.fields;
  const { schema, parts } = CATALOG.datasets[(kind as Extract<Kind, { slice: unknown }>).dataset];
  return (kind as Extract<Kind, { slice: unknown }>).slice.schemaOf(schema ?? z.record(z.string(), parts.schema), name);
}

const isObject = (value: Json | undefined): value is JsonObject => value !== null && typeof value === "object" && !Array.isArray(value);

const optionsOf = (schema: z.ZodUnion | z.ZodDiscriminatedUnion): z.ZodType[] => schema.options.map((option) => coreOf(option as z.ZodType));

/** A key the schema does not name, however loosely the schema itself treats it. */
export function unknownKeys(schema: z.ZodType, value: Json, at: IssuePath = []): Problem[] {
  const core = coreOf(schema);
  if (core instanceof z.ZodUnion) return closestOption(optionsOf(core), value, at);
  if (Array.isArray(value)) {
    if (core instanceof z.ZodArray) return value.flatMap((item, i) => unknownKeys(core.element as z.ZodType, item, [...at, i]));
    if (core instanceof z.ZodTuple) return value.flatMap((item, i) => (core.def.items[i] ? unknownKeys(core.def.items[i] as z.ZodType, item, [...at, i]) : []));
    return [];
  }
  if (!isObject(value)) return [];
  if (core instanceof z.ZodRecord) return Object.entries(value).flatMap(([key, child]) => unknownKeys(core.valueType as z.ZodType, child, [...at, key]));
  const shape: Record<string, z.ZodType> = core instanceof z.ZodObject ? core.shape : {};
  return Object.entries(value).flatMap(([key, child]) =>
    Object.hasOwn(shape, key) ? unknownKeys(shape[key] as z.ZodType, child, [...at, key]) : [{ path: [...at, key], message: unknownKeyMessage(key, Object.keys(shape)) }],
  );
}

function unknownKeyMessage(key: string, known: string[]): string {
  return known.length === 0 ? `"${key}" is not a field here` : `"${key}" is not a field here; the fields are ${known.join(", ")}`;
}

function closestOption(options: z.ZodType[], value: Json, at: IssuePath): Problem[] {
  const accepted = options.find((option) => option.safeParse(value).success);
  const candidates = accepted ? [accepted] : options.filter((option) => !hasWrongLiteral(option, value));
  const found = (candidates.length > 0 ? candidates : options).map((option) => unknownKeys(option, value, at));
  return found.reduce((least, each) => (each.length < least.length ? each : least));
}

function hasWrongLiteral(option: z.ZodType, value: Json): boolean {
  if (!(option instanceof z.ZodObject) || !isObject(value)) return false;
  return Object.entries(option.shape as Record<string, z.ZodType>).some(([key, field]) => {
    const core = coreOf(field);
    return core instanceof z.ZodLiteral && !core.safeParse(value[key]).success;
  });
}

function typeOf(core: z.ZodType): string {
  if (core instanceof z.ZodString) return "text";
  if (core instanceof z.ZodNumber) return "number";
  if (core instanceof z.ZodBoolean) return "true or false";
  if (core instanceof z.ZodLiteral) return [...core.values].map((value) => JSON.stringify(value)).join(" or ");
  if (core instanceof z.ZodEnum) {
    const choices = core.options.map((option) => JSON.stringify(option));
    return choices.slice(0, SHOWN_CHOICES).join(", ") + (choices.length > SHOWN_CHOICES ? ", ..." : "");
  }
  if (core instanceof z.ZodArray) return `list of ${typeOf(coreOf(core.element as z.ZodType))}`;
  if (core instanceof z.ZodTuple) return `[${core.def.items.map((item) => typeOf(coreOf(item as z.ZodType))).join(", ")}]`;
  if (core instanceof z.ZodUnion) return [...new Set(optionsOf(core).map(typeOf))].join(" or ");
  if (core instanceof z.ZodObject || core instanceof z.ZodRecord) return "object";
  return "text";
}

/** `.describe()` may sit on the field, on what it wraps, or on both sides of a pipe. */
function descriptionOf(schema: z.ZodType): string {
  if (schema.description !== undefined) return schema.description;
  if (schema instanceof z.ZodPipe) return descriptionOf((schema.def.in instanceof z.ZodTransform ? schema.def.out : schema.def.in) as z.ZodType);
  const inner = (schema.def as { innerType?: z.ZodType }).innerType;
  return inner === undefined ? "" : descriptionOf(inner);
}

const isNullable = (schema: z.ZodType): boolean => schema instanceof z.ZodNullable || (schema instanceof z.ZodOptional && isNullable(schema.unwrap() as z.ZodType));

const isLeaf = (core: z.ZodType): boolean => childrenOf(core).length === 0;

function childrenOf(core: z.ZodType): Array<[string, z.ZodType]> {
  if (core instanceof z.ZodObject) return Object.entries(core.shape as Record<string, z.ZodType>).map(([key, field]) => [`.${key}`, field]);
  if (core instanceof z.ZodRecord) return [[`.${ANY_KEY}`, core.valueType as z.ZodType]];
  if (core instanceof z.ZodArray) return isLeaf(coreOf(core.element as z.ZodType)) ? [] : [[EACH, core.element as z.ZodType]];
  if (core instanceof z.ZodUnion) return optionsOf(core).flatMap(childrenOf);
  return [];
}

/** Every field of a file, in the schema's order. A path several shapes of a list share is one line with all their types. */
export function listFields(schema: z.ZodType): Field[] {
  const byPath = new Map<string, Field>();
  for (const field of fieldsUnder(schema)) {
    const known = byPath.get(field.path);
    const types = new Set([...(known?.type.split(" or ") ?? []), ...field.type.split(" or ")]);
    byPath.set(field.path, known === undefined ? field : { ...known, type: [...types].join(" or "), isOptional: known.isOptional || field.isOptional, description: known.description || field.description });
  }
  return [...byPath.values()];
}

function fieldsUnder(schema: z.ZodType, at = ""): Field[] {
  const core = coreOf(schema);
  const description = descriptionOf(schema);
  const isTold = isLeaf(core) || description !== "";
  const own = isTold ? [{ path: at.replace(/^\./, ""), type: `${typeOf(core)}${isNullable(schema) ? " or null" : ""}`, isOptional: schema.safeParse(undefined).success, description }] : [];
  return [...own, ...childrenOf(core).flatMap(([step, child]) => fieldsUnder(child, `${at}${step}`))];
}

/** Fields the schema lets hold anything, where a misspelled key would pass unseen. */
export function opaqueFields(schema: z.ZodType, at = ""): string[] {
  const core = coreOf(schema);
  const isOpaque = core instanceof z.ZodAny || core instanceof z.ZodCustom || (core instanceof z.ZodObject && core.def.catchall !== undefined && !(core.def.catchall instanceof z.ZodNever));
  return [...(isOpaque ? [at.replace(/^\./, "")] : []), ...childrenOf(core).flatMap(([step, child]) => opaqueFields(child, `${at}${step}`))];
}

/** The least a new thing's file can hold: every required field, empty, with its own name filled in. */
export function startOf(kind: Kind, name: string): Json {
  const start = exampleOf(fieldsOf(kind, name));
  const idPaths = ("slice" in kind ? kind.slice.idPaths : undefined) ?? [];
  return idPaths.reduce((value, path) => withText(value, path, name), start);
}

function exampleOf(schema: z.ZodType): Json {
  if (schema instanceof z.ZodNullable) return null;
  const core = coreOf(schema);
  if (core instanceof z.ZodLiteral) return [...core.values][0] as Json;
  if (core instanceof z.ZodEnum) return core.options[0] as Json;
  if (core instanceof z.ZodNumber) return 0;
  if (core instanceof z.ZodBoolean) return false;
  if (core instanceof z.ZodArray || core instanceof z.ZodTuple) return [];
  if (core instanceof z.ZodUnion) return exampleOf(optionsOf(core)[0] as z.ZodType);
  if (core instanceof z.ZodRecord) return {};
  if (!(core instanceof z.ZodObject)) return "";
  const required = Object.entries(core.shape as Record<string, z.ZodType>).filter(([, field]) => !field.safeParse(undefined).success);
  return Object.fromEntries(required.map(([key, field]) => [key, exampleOf(field)]));
}

function withText(value: Json, [key, ...rest]: readonly string[], text: string): Json {
  if (key === undefined) return text;
  const holder = isObject(value) ? value : {};
  return { ...holder, [key]: withText(holder[key] ?? {}, rest, text) };
}
