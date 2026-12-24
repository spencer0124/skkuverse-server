import type { JsonObject } from "./kind";

type Localized = { ko?: string };

export const koOf = (text: unknown): string => (text as Localized | undefined)?.ko ?? "";

export const nameLabel = (value: JsonObject): string => koOf(value.name);

const SHOWN_BANNERS = 4;

/** The banners in their order, each by its id and the day it stops. */
export function bannersLabel(carousel: JsonObject): string {
  const items = (carousel.items ?? []) as JsonObject[];
  const named = items.map((item) => (item.type === "default" ? "the app's own banner" : `${String(item.id)}${typeof item.endAt === "string" ? ` until ${item.endAt.slice(0, 16)}` : ""}`));
  const more = named.length > SHOWN_BANNERS ? [`and ${named.length - SHOWN_BANNERS} more`] : [];
  return [...named.slice(0, SHOWN_BANNERS), ...more].join(", ");
}
