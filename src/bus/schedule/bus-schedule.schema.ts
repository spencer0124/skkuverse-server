import { z } from "zod";
import { isRecord } from "../../shared/object.util";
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

const WEEK_START = /^\d{4}-\d{2}-\d{2}$/;
const WEEK_START_MESSAGE = "from must be YYYY-MM-DD";

// `?from=A&from=B` arrives as an array, which the string check refuses with the same message.
export const weekQuery = z.object({
  from: z.string({ error: WEEK_START_MESSAGE }).regex(WEEK_START, { error: WEEK_START_MESSAGE }).optional(),
});
