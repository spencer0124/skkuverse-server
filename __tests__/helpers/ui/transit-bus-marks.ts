/**
 * The `mark` each bus item of GET /ui/home/transit states since a card can say its group's timetable is not posted
 * yet (ADR 0015, D9), for a test that pinned a body served before the field. Every card in a pinned body has a
 * timetable or none to post, so each bus item now states `mark: null`, after its `subtitle` and ahead of its `icon`,
 * as the tab's mapper places it.
 *
 * `withBusItemMarks` derives the answer served with the field from a pinned one: the body with every bus item, at the
 * top of a section or inside a group, stating it, and the weak ETag Express computes over the body's bytes. The pinned
 * files are unchanged, and with every `mark` removed the body is the pinned one.
 */
import crypto from "crypto";

type Item = Record<string, unknown> & { kind?: string; items?: Item[] };
type Body = { data?: { sections?: Array<{ items: Item[] }> } } & Record<string, unknown>;

function withBusItemMark(item: Item): Item {
  if (item.kind === "group" && Array.isArray(item.items)) return { ...item, items: item.items.map(withBusItemMark) };
  if (item.kind !== "bus") return item;
  return Object.fromEntries(Object.entries(item).flatMap(([key, value]) => (key === "subtitle" ? [[key, value], ["mark", null]] : [[key, value]])));
}

/** `body` with every bus item stating `mark: null`. */
export function withBusMarks<T>(body: T): T {
  const { data } = body as Body;
  if (!data?.sections) return body;
  return { ...body, data: { ...data, sections: data.sections.map((section) => ({ ...section, items: section.items.map(withBusItemMark) })) } };
}

// QUIRK(express): the default weak ETag, W/"<length hex>-<first 27 chars of the base64 SHA-1>" of the body bytes.
export function weakEtagOf(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  return `W/"${bytes.length.toString(16)}-${crypto.createHash("sha1").update(bytes).digest("base64").substring(0, 27)}"`;
}

/** The pinned answer `pinned` as served once each bus item states its mark, its ETag recomputed over the new bytes. */
export function withBusItemMarks<T extends { etag: string | null; body: unknown }>(pinned: T): T {
  const body = withBusMarks(pinned.body);
  return { ...pinned, body, etag: weakEtagOf(JSON.stringify(body)) };
}
