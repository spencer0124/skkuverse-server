import { z } from "zod";
import { isCalendarDate } from "../../shared/calendar-date.util";
import type { ShuttleRevisionDoc } from "./bus-shuttle-facts.document";

const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, { error: "must be a calendar date" });

const run = z.object({
  time: z.string().regex(CLOCK),
  routeType: z.string(),
  busCount: z.int(),
  notes: z.string().nullable(),
  stopTimes: z.array(z.string().regex(CLOCK).nullable()),
  basis: z.enum(["posted", "previous"]),
});

const dayPattern = z.object({ days: z.array(z.int().min(1).max(7)), runs: z.array(run) });

// WHY: a day in two patterns has two timetables; the crawler's audit holds such a record, and this read refuses one.
const timetable = z
  .object({ service: z.string(), patterns: z.array(dayPattern) })
  .refine(({ patterns }) => new Set(patterns.flatMap((p) => p.days)).size === patterns.flatMap((p) => p.days).length, {
    error: "a day is in two patterns",
    path: ["patterns"],
  });

const academicPeriod = z.object({ type: z.literal("academic"), year: z.int(), kind: z.enum(["semester1", "summer", "semester2", "winter"]) });
const datedPeriod = z
  .object({ type: z.literal("dated"), start: day, end: day })
  .refine(({ start, end }) => start <= end, { error: "ends before it starts", path: ["end"] });

// WHY: as a day in two patterns, a service with two timetables in one period has two for a date; the crawler's audit holds it.
const period = z
  .object({ period: z.discriminatedUnion("type", [academicPeriod, datedPeriod]), label: z.string().nullable(), timetables: z.array(timetable) })
  .refine(({ timetables }) => new Set(timetables.map((t) => t.service)).size === timetables.length, {
    error: "a service has two timetables",
    path: ["timetables"],
  });

const service = z.object({
  id: z.string(),
  boarding: z.array(z.object({ routeType: z.string().nullable(), place: z.string() })),
  fare: z.string().nullable(),
  hours: z.array(z.object({ label: z.string(), text: z.string() })),
});

const shuttleFacts = z.object({ services: z.array(service), periods: z.array(period), contacts: z.array(z.object({ label: z.string(), phone: z.string() })) });

// CONTRACT(skkuverse-crawler): skkuverse-crawler/docs/content/shuttle-revision.schema.json, vendored as
// contracts/consumed/shuttle-revision.schema.json and pinned by __tests__/contracts/shuttle-revision.test.ts.
export const storedShuttleRevision = z.object({ subject: z.string(), revision: z.int(), facts: shuttleFacts }) satisfies z.ZodType<ShuttleRevisionDoc>;
