import type { JsonObject } from "./kind";

type Localized = { ko?: string };

export const koOf = (text: unknown): string => (text as Localized | undefined)?.ko ?? "";

export const nameLabel = (value: JsonObject): string => koOf(value.name);

export function bannerCount(carousel: JsonObject): string {
  const items = (carousel.items ?? []) as JsonObject[];
  const images = items.filter((item) => item.type === "image").length;
  return `${images} of our own${images < items.length ? ", and the default banner" : ""}`;
}
