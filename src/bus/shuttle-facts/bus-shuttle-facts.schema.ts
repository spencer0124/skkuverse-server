import { z } from "zod";
import { isCalendarDate } from "../../shared/calendar-date.util";
import type { StoredTermVersion, TermVersionDoc } from "./bus-shuttle-facts.document";

const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, { error: "must be a calendar date" });

const run = z.object({
  time: z.string().regex(CLOCK),
  routeType: z.string(),
  busCount: z.int(),
  notes: z.string().nullable(),
  stopTimes: z.array(z.string().regex(CLOCK).nullable()),
});

const dayPattern = z.object({ days: z.array(z.int().min(1).max(7)), runs: z.array(run) });

const timetable = z.array(dayPattern).refine((patterns) => new Set(patterns.flatMap((p) => p.days)).size === patterns.flatMap((p) => p.days).length, {
  error: "a day is in two patterns",
});

const service = z.object({
  id: z.string(),
  boarding: z.array(z.object({ routeType: z.string().nullable(), place: z.string() })),
  fare: z.string().nullable(),
  hours: z.array(z.union([z.string(), z.object({ label: z.string(), text: z.string() })])),
  notes: z.array(z.string()),
  timetable,
});

const dates = z.object({ start: day, end: day }).refine(({ start, end }) => start <= end, { error: "ends before it starts", path: ["end"] });

const termFacts = z.object({
  title: z.string(),
  dates: dates.nullable(),
  services: z.array(service).refine((services) => new Set(services.map((s) => s.id)).size === services.length, { error: "a service is listed twice" }),
  contacts: z.array(z.object({ label: z.string(), phone: z.string() })),
  notes: z.array(z.string()),
});

const term = z.object({ year: z.int(), kind: z.enum(["semester1", "summer", "semester2", "winter"]) });

export const storedTermVersion = z.object({ subject: z.string(), term, version: z.int(), facts: termFacts }) satisfies z.ZodType<TermVersionDoc>;

export const storedTermVersionIdentity = z.object({ term, version: z.int() });

export function parseTermVersion(doc: unknown): { stored: StoredTermVersion; error: z.ZodError | null } {
  const parsed = storedTermVersion.safeParse(doc);
  if (parsed.success) return { stored: { term: parsed.data.term, version: parsed.data.version, facts: parsed.data.facts }, error: null };
  const identity = storedTermVersionIdentity.safeParse(doc);
  return { stored: identity.success ? { ...identity.data, facts: null } : { term: null, version: null, facts: null }, error: parsed.error };
}
