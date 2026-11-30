import { ObjectId } from "mongodb";
import { z } from "zod";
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

export const noticePlacesRequest = z.object({ date: z.iso.date({ error: "date must be a calendar date, YYYY-MM-DD" }).optional() });

export type NoticePlacesRequest = z.output<typeof noticePlacesRequest>;
