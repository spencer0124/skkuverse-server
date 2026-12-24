import { isMediaUrl } from "../../src/infra/media-url";
import type { IssuePath } from "../datasets/catalog-types";
import type { Json, Problem, World } from "./kind";

interface FoundText {
  path: IssuePath;
  text: string;
}

function textsIn(value: Json | null, path: IssuePath = []): FoundText[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (value === null || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap((item, i) => textsIn(item, [...path, i]));
  return Object.entries(value).flatMap(([key, child]) => textsIn(child, [...path, key]));
}

export async function pictureProblem(url: string, world: World): Promise<string | null> {
  const response = await world.fetch(url, { method: "HEAD" });
  if (!response.ok) return `${url} answers ${response.status}: upload the picture first`;
  const type = response.headers.get("content-type") ?? "no type";
  return type.startsWith("image/") ? null : `${url} answers with ${type}, which is no picture`;
}

/** Only pictures the change brings in are asked for: one already shown is not this change's fault. */
export async function newPictureProblems(before: Json | null, after: Json | null, world: World): Promise<Problem[]> {
  const known = new Set(textsIn(before).map(({ text }) => text));
  const added = textsIn(after).filter(({ text }) => isMediaUrl(text) && !known.has(text));
  const found = await Promise.all(added.map(async ({ path, text }) => ({ path, message: await pictureProblem(text, world) })));
  return found.flatMap(({ path, message }) => (message === null ? [] : [{ path, message }]));
}
