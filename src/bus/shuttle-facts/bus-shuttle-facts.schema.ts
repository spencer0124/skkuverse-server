import { z } from "zod";
import { isCalendarDate } from "../../shared/calendar-date.util";
import type { TermVersionDoc } from "./bus-shuttle-facts.document";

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

// WHY: a day in two patterns has two timetables; the crawler's audit holds such a record, and this read refuses one.
const timetable = z.array(dayPattern).refine((patterns) => new Set(patterns.flatMap((p) => p.days)).size === patterns.flatMap((p) => p.days).length, {
  error: "a day is in two patterns",
});

const service = z.object({
  id: z.string(),
  boarding: z.array(z.object({ routeType: z.string().nullable(), place: z.string() })),
  fare: z.string().nullable(),
  hours: z.array(z.object({ label: z.string(), text: z.string() })),
  notes: z.array(z.string()),
  timetable,
});

const dates = z.object({ start: day, end: day }).refine(({ start, end }) => start <= end, { error: "ends before it starts", path: ["end"] });

// WHY: a service listed twice in one term has two timetables for a date; the crawler's audit holds it.
const termFacts = z.object({
  title: z.string(),
  dates: dates.nullable(),
  services: z.array(service).refine((services) => new Set(services.map((s) => s.id)).size === services.length, { error: "a service is listed twice" }),
  contacts: z.array(z.object({ label: z.string(), phone: z.string() })),
  notes: z.array(z.string()),
});

const term = z.object({ year: z.int(), kind: z.enum(["semester1", "summer", "semester2", "winter"]) });

// CONTRACT(skkuverse-crawler): skkuverse-crawler/docs/content/shuttle-revision.schema.json, vendored as
// contracts/consumed/shuttle-revision.schema.json and pinned by __tests__/contracts/shuttle-revision.test.ts.
export const storedTermVersion = z.object({ subject: z.string(), term, version: z.int(), facts: termFacts }) satisfies z.ZodType<TermVersionDoc>;

// WHY: what tells a term version apart from the others, read when its facts are refused, so the term's older version can serve.
export const storedTermVersionIdentity = z.object({ term, version: z.int() });
