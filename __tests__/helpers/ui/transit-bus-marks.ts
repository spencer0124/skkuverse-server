import crypto from "crypto";

type Item = Record<string, unknown> & { kind?: string; items?: Item[] };
type Body = { data?: { sections?: Array<{ items: Item[] }> } } & Record<string, unknown>;

function withBusItemMark(item: Item): Item {
  if (item.kind === "group" && Array.isArray(item.items)) return { ...item, items: item.items.map(withBusItemMark) };
  if (item.kind !== "bus") return item;
  return Object.fromEntries(Object.entries(item).flatMap(([key, value]) => (key === "subtitle" ? [[key, value], ["mark", null]] : [[key, value]])));
}

export function withBusMarks<T>(body: T): T {
  const { data } = body as Body;
  if (!data?.sections) return body;
  return { ...body, data: { ...data, sections: data.sections.map((section) => ({ ...section, items: section.items.map(withBusItemMark) })) } };
}

// Express's default weak ETag: W/"<length hex>-<first 27 chars of the base64 SHA-1>" of the body bytes.
export function weakEtagOf(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  return `W/"${bytes.length.toString(16)}-${crypto.createHash("sha1").update(bytes).digest("base64").substring(0, 27)}"`;
}

export function withBusItemMarks<T extends { etag: string | null; body: unknown }>(pinned: T): T {
  const body = withBusMarks(pinned.body);
  return { ...pinned, body, etag: weakEtagOf(JSON.stringify(body)) };
}
