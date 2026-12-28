import { z } from "zod";
import { isCalendarDate } from "../../shared/calendar-date.rules";
import { isRecord } from "../../shared/object.util";
import { serviceConfigOf } from "../bus.rules";
import type { BusOverrideDoc, BusScheduleDoc, OverrideNotice } from "./bus-schedule.document";
import type { ScheduleEntry } from "./bus-schedule.wire";

const storedEntry = z.custom<ScheduleEntry>(isRecord);
const storedNotice = z.custom<OverrideNotice>(isRecord);

export const busScheduleDoc = z.object({
  serviceId: z.string(),
  patternId: z.string(),
  days: z.array(z.number()),
  entries: z.array(storedEntry),
  effectiveFrom: z.string().optional(),
  effectiveUntil: z.string().optional(),
}) satisfies z.ZodType<BusScheduleDoc>;

const overrideFields = {
  serviceId: z.string(),
  date: z.string(),
  label: z.string().nullish(),
  notices: z.array(storedNotice),
};

export const busOverrideDoc = z.discriminatedUnion("type", [
  z.object({ ...overrideFields, type: z.literal("replace"), entries: z.array(storedEntry) }),
  z.object({ ...overrideFields, type: z.literal("noService"), entries: z.array(storedEntry).optional() }),
]) satisfies z.ZodType<BusOverrideDoc>;

const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, { error: "must be HH:mm, 24-hour" });

const writableRun = z
  .strictObject({
    time: clock.describe("Departure from the first stop, HH:mm"),
    routeType: z.string().min(1).describe("Which badge the run carries, such as regular or hakbu"),
    busCount: z.int().min(1).describe("How many buses leave at this time"),
    notes: z.string().min(1).nullable().describe("A line under the run, or null"),
    stopTimes: z.array(clock.nullable()).min(2).optional().describe("One time per stop, the first equal to time, null where the time is estimated; left out for a service with no stop sequence"),
  })
  .superRefine(({ time, stopTimes = [] }, ctx) => {
    if (stopTimes.length > 0 && stopTimes[0] !== time) ctx.addIssue({ code: "custom", path: ["stopTimes", 0], message: `must equal the run's time, ${time}` });
    let previous = "";
    stopTimes.forEach((stopTime, position) => {
      if (stopTime !== null && stopTime < previous) ctx.addIssue({ code: "custom", path: ["stopTimes", position], message: `must not go back in time: it follows ${previous}` });
      previous = stopTime ?? previous;
    });
  });

const writableRuns = z
  .array(writableRun)
  .min(1, { error: "must list a run: a day without one is a noService day" })
  .superRefine((runs, ctx) =>
    runs.forEach(({ time, routeType }, position) => {
      const earlier = runs.slice(0, position);
      if (earlier.some((run) => run.time === time && run.routeType === routeType)) ctx.addIssue({ code: "custom", path: [position], message: `${time} ${routeType} is listed twice: raise busCount instead` });
      const previous = earlier.at(-1);
      if (previous && time < previous.time) ctx.addIssue({ code: "custom", path: [position, "time"], message: `must be in time order: it follows ${previous.time}` });
    }),
  );

const writableNotices = z.array(
  z.strictObject({ style: z.enum(["info", "warning"]).describe("How the app draws the notice"), text: z.string().min(1).describe("The notice, as riders read it") }),
);

const writableFields = {
  serviceId: z.string().refine((id) => serviceConfigOf(id) !== undefined, { error: "is no shuttle service the server defines" }).describe("The shuttle service, such as campus-inja"),
  date: z.string().refine(isCalendarDate, { error: "must be a calendar date, YYYY-MM-DD" }).describe("The one day this replaces, in KST"),
  label: z.string().min(1).nullable().describe("The day's title, or null"),
};

export const writableBusOverride = z.discriminatedUnion("type", [
  z.strictObject({
    ...writableFields,
    type: z.literal("replace").describe("The day runs exactly the entries listed, and no regular run"),
    notices: writableNotices.describe("Shown after the service's own notices"),
    entries: writableRuns.describe("Every run of the day, in time order"),
  }),
  z.strictObject({
    ...writableFields,
    type: z.literal("noService").describe("No run all day"),
    notices: writableNotices.min(1, { error: "must say why: the app skips a closed day with no notice" }).describe("Shown instead of the runs"),
  }),
]) satisfies z.ZodType<BusOverrideDoc>;

const WEEK_START = /^\d{4}-\d{2}-\d{2}$/;
const WEEK_START_MESSAGE = "from must be YYYY-MM-DD";

// `?from=A&from=B` arrives as an array, which the string check refuses with the same message.
export const weekQuery = z.object({
  from: z.string({ error: WEEK_START_MESSAGE }).regex(WEEK_START, { error: WEEK_START_MESSAGE }).optional(),
});
