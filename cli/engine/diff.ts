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

function idsOf(items: Json[]): string[] | null {
  const ids = items.map((item) => (isObject(item) && typeof item.id === "string" ? item.id : null));
  return ids.every((id) => id !== null) && new Set(ids).size === ids.length ? ids : null;
}

function listById(path: string, before: Json[], after: Json[], [oldIds, newIds]: [string[], string[]]): Difference[] {
  const oldById = new Map(oldIds.map((id, i) => [id, before[i] as Json]));
  const newById = new Map(newIds.map((id, i) => [id, after[i] as Json]));
  const [keptBefore, keptAfter] = [oldIds.filter((id) => newById.has(id)), newIds.filter((id) => oldById.has(id))];
  const moved: Difference[] = isDeepStrictEqual(keptBefore, keptAfter) ? [] : [{ sign: "~", path: `${path} (order)`, before: oldIds, after: newIds }];
  const removed = oldIds.filter((id) => !newById.has(id)).map((id): Difference => ({ sign: "-", path: `${path}[${id}]`, before: oldById.get(id) }));
  const rest = newIds.flatMap((id): Difference[] => {
    const [was, is] = [oldById.get(id), newById.get(id) as Json];
    return was === undefined ? [{ sign: "+", path: `${path}[${id}]`, after: is }] : differencesOf(was, is, `${path}[${id}]`);
  });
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
    const ids = [idsOf(before), idsOf(after)] as const;
    return ids[0] && ids[1] ? listById(path, before, after, [ids[0], ids[1]]) : listByPlace(path, before, after);
  }
  if (!isObject(before) || !isObject(after)) return [{ sign: "~", path, before, after }];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key): Difference[] => {
    const [was, is] = [before[key], after[key]];
    if (is === undefined) return [{ sign: "-", path: inside(path, key), before: was }];
    if (was === undefined) return [{ sign: "+", path: inside(path, key), after: is }];
    return differencesOf(was, is, inside(path, key));
  });
}

/** A whole thing that comes or goes is told field by field too. */
export function thingDifferences(before: Json | null, after: Json | null): Difference[] {
  const known = before ?? after;
  if (known === null) return [];
  if (isObject(known)) return differencesOf(before ?? {}, after ?? {});
  if (before === null) return [{ sign: "+", path: "", after: known }];
  return after === null ? [{ sign: "-", path: "", before }] : differencesOf(before, after);
}
