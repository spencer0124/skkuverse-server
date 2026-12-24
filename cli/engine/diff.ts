import { isDeepStrictEqual } from "node:util";
import type { IssuePath } from "../datasets/catalog-types";
import type { Json, JsonObject } from "../kinds/kind";
import type { Difference } from "../output/answer";

const isObject = (value: Json): value is JsonObject => value !== null && typeof value === "object" && !Array.isArray(value);

export const isSame = (a: Json | null, b: Json | null): boolean => isDeepStrictEqual(a, b);

export function pathText(path: IssuePath): string {
  return path.reduce<string>((text, step) => (typeof step === "number" ? `${text}[${step}]` : text === "" ? String(step) : `${text}.${String(step)}`), "");
}

const inside = (path: string, key: string): string => (path === "" ? key : `${path}.${key}`);

/** The fields that name an item of a list, whichever the item has; a list of ids names its items itself. */
const NAMING_FIELDS = ["id", "trainNo", "topisId", "groupId", "stationId", "station", "stopId"] as const;

const ID = /^[\w.:/-]{1,60}$/;

const nameOf = (item: Json): string | null => {
  if (typeof item === "string") return ID.test(item) ? item : null;
  const names = isObject(item) ? NAMING_FIELDS.map((field) => item[field]) : [];
  return names.find((name) => typeof name === "string") ?? null;
};

function namesOf(items: Json[]): string[] | null {
  const names = items.map(nameOf);
  return names.every((name) => name !== null) && new Set(names).size === names.length ? names : null;
}

function placeIn(names: readonly string[], name: string): string {
  const at = names.indexOf(name);
  if (at === 0) return names.length === 1 ? "the only one" : "first";
  return `${at === names.length - 1 ? "last, " : ""}after ${names[at - 1]}`;
}

function listByName(path: string, before: Json[], after: Json[], [oldNames, newNames]: [string[], string[]]): Difference[] {
  const was = new Map(oldNames.map((name, i) => [name, before[i] as Json]));
  const is = new Map(newNames.map((name, i) => [name, after[i] as Json]));
  const [keptBefore, keptAfter] = [oldNames.filter((name) => is.has(name)), newNames.filter((name) => was.has(name))];
  const moved: Difference[] = isDeepStrictEqual(keptBefore, keptAfter) ? [] : [{ sign: "~", path: `${path} (order)`.trim(), before: oldNames, after: newNames }];
  const removed = oldNames.filter((name) => !is.has(name)).map((name): Difference => ({ sign: "-", path: `${path}[${name}]`, before: was.get(name) }));
  const rest = newNames.flatMap((name): Difference[] =>
    was.has(name) ? differencesOf(was.get(name) as Json, is.get(name) as Json, `${path}[${name}]`) : [{ sign: "+", path: `${path}[${name}]`, after: is.get(name), place: placeIn(newNames, name) }],
  );
  return [...moved, ...removed, ...rest];
}

function listByPlace(path: string, before: Json[], after: Json[]): Difference[] {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && isSame(before[start] as Json, after[start] as Json)) start += 1;
  let end = 0;
  while (end < shorter - start && isSame(before[before.length - 1 - end] as Json, after[after.length - 1 - end] as Json)) end += 1;
  const [removed, added] = [before.slice(start, before.length - end), after.slice(start, after.length - end)];
  if (removed.length === added.length) return removed.flatMap((was, i) => differencesOf(was, added[i] as Json, `${path}[${start + i}]`));
  return [
    ...removed.map((was, i): Difference => ({ sign: "-", path: `${path}[${start + i}]`, before: was })),
    ...added.map((is, i): Difference => ({ sign: "+", path: `${path}[${start + i}]`, after: is })),
  ];
}

export function differencesOf(before: Json, after: Json, path = ""): Difference[] {
  if (isSame(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after)) {
    const [oldNames, newNames] = [namesOf(before), namesOf(after)];
    return oldNames && newNames ? listByName(path, before, after, [oldNames, newNames]) : listByPlace(path, before, after);
  }
  if (!isObject(before) || !isObject(after)) return [{ sign: "~", path, before, after }];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key): Difference[] => {
    const [was, is] = [before[key], after[key]];
    if (is === undefined) return [{ sign: "-", path: inside(path, key), before: was }];
    if (was === undefined) return [{ sign: "+", path: inside(path, key), after: is }];
    return differencesOf(was, is, inside(path, key));
  });
}

export function thingDifferences(before: Json | null, after: Json | null): Difference[] {
  const known = before ?? after;
  if (known === null) return [];
  if (isObject(known)) return differencesOf(before ?? {}, after ?? {});
  if (before === null) return [{ sign: "+", path: "", after: known }];
  return after === null ? [{ sign: "-", path: "", before }] : differencesOf(before, after);
}
