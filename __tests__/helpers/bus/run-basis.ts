/**
 * The basis each shuttle timetable entry states since published shuttle facts (ADR 0015, D9), for a test that pinned
 * a body served before the field. Every timetable a pinned body holds came from the stored patterns, so each entry
 * now states `basis: "posted"`, after its stored keys and ahead of a served estimate's `eta`, as the schedule service
 * and the smart view place it.
 *
 * `withPostedBasis` derives the answer served with the field from a pinned one: the body with every entry of every
 * day of its `data` stating it, and the ETag with its md5 over that `data`, as the week and smart routes compute it; a
 * body with no days is returned as pinned. `withoutBasis` removes every entry's `basis`, so a test asserts both the
 * new body and that nothing else changed. The pinned files are unchanged.
 */
import crypto from "crypto";

type Entry = Record<string, unknown>;
type Day = { schedule: Entry[] } & Record<string, unknown>;
type Body = { data?: { days?: Day[] } & Record<string, unknown> } & Record<string, unknown>;

function withEntries(body: Body, toEntry: (entry: Entry) => Entry): Body {
  const days = body.data?.days;
  if (!Array.isArray(days)) return body;
  return { ...body, data: { ...body.data, days: days.map((day) => ({ ...day, schedule: day.schedule.map(toEntry) })) } };
}

function withPostedEntryBasis({ eta, ...stored }: Entry): Entry {
  return eta === undefined ? { ...stored, basis: "posted" } : { ...stored, basis: "posted", eta };
}

/** The pinned answer `pinned` as served once each entry states its basis, its ETag recomputed when its body changed. */
export function withPostedBasis<T extends { etag: string | null; body: unknown }>(pinned: T): T {
  const body = withEntries(pinned.body as Body, withPostedEntryBasis);
  if (body === pinned.body || pinned.etag === null) return { ...pinned, body };
  const hash = crypto.createHash("md5").update(JSON.stringify(body.data)).digest("hex");
  return { ...pinned, body, etag: pinned.etag.replace(/[0-9a-f]{32}(?="$)/, hash) };
}

/** `body` with no entry's `basis`. */
export function withoutBasis(body: unknown): unknown {
  return withEntries(body as Body, ({ basis: _basis, ...entry }) => entry);
}
