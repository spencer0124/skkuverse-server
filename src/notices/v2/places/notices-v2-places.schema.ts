import { ObjectId } from "mongodb";
import { z } from "zod";
import { toDayNumber } from "../../../shared/calendar-date.util";
import { MAX_WINDOW_DAYS } from "./notices-v2-places.constants";
import type { PlacedNoticeRow } from "./notices-v2-places.document";

// WHY: the schedule passes through as stored: NoticesScheduleService parses it, and leaves out one it refuses.
export const placedNoticeRow = z.object({
  _id: z.instanceof(ObjectId),
  sourceId: z.string(),
  articleNo: z.number(),
  title: z.string(),
  department: z.string().nullish(),
  dupOf: z.instanceof(ObjectId).nullish(),
  schedule: z.unknown().optional(),
}) satisfies z.ZodType<PlacedNoticeRow>;

const calendarDay = z.iso.date({ error: "from and to must be calendar dates, YYYY-MM-DD" });

export const noticePlacesRequest = z
  .object({ from: calendarDay.optional(), to: calendarDay.optional() })
  .refine(({ from, to }) => (from === undefined) === (to === undefined), { error: "from and to come together, or neither", path: [] })
  .refine(({ from, to }) => from === undefined || to === undefined || (from <= to && toDayNumber(to) - toDayNumber(from) < MAX_WINDOW_DAYS), { error: `to must be from or one of the ${MAX_WINDOW_DAYS - 1} days after it`, path: [] });

export type NoticePlacesRequest = z.output<typeof noticePlacesRequest>;
