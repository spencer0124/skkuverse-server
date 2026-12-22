import { z } from "zod";
import { AUDIENCE_LEVELS, AUDIENCE_STATUSES, BRIEF_LANGUAGES, SCHEDULE_FREQUENCIES, SCHEDULE_STATUSES, SCHEDULE_WEEKDAYS } from "./notices.constants";

// `time` is `HH:MM`; only an end may read `24:00`.
const schedulePointWith = (clock: RegExp) => z.object({ date: z.iso.date(), time: z.string().regex(clock).optional(), latest: z.iso.date().optional() });
const scheduleStart = schedulePointWith(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const scheduleEnd = schedulePointWith(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/);
// `name` and `mapTarget` are null when no stored id names a place building knows.
const schedulePlace = z.object({ text: z.string(), name: z.string().nullable(), mapTarget: z.object({ skkuId: z.number(), spaceCd: z.string().nullable() }).nullable() });
const scheduleEntry = {
  id: z.string(), title: z.string(), status: z.enum(SCHEDULE_STATUSES), start: scheduleStart.optional(), end: scheduleEnd.optional(),
  rrule: z.object({ freq: z.enum(SCHEDULE_FREQUENCIES), byDay: z.array(z.enum(SCHEDULE_WEEKDAYS)).optional(), until: z.iso.date().optional() }).optional(),
  exdate: z.array(z.iso.date()).optional(), gaps: z.array(z.object({ start: scheduleStart, end: scheduleEnd })).optional(),
  rdate: z.array(z.object({ start: scheduleStart, end: scheduleEnd.optional() })).optional(), place: schedulePlace.optional(),
  // `omittedCount` is null for a series with no end.
  occurrences: z.array(z.object({ start: scheduleStart.optional(), end: scheduleEnd.optional() })), omittedCount: z.int().min(0).nullable(),
};

export const noticeScheduleItem = z.object({ ...scheduleEntry, parts: z.array(z.object(scheduleEntry)).optional() });

export type NoticeScheduleItem = z.input<typeof noticeScheduleItem>;

// `place` is the first of `places`; both are absent when the entry has none.
const scheduleEntryV2 = { ...scheduleEntry, places: z.array(schedulePlace).min(1).optional() };

export const noticeScheduleItemV2 = z.object({ ...scheduleEntryV2, parts: z.array(z.object(scheduleEntryV2)).optional() });

export type NoticeScheduleItemV2 = z.input<typeof noticeScheduleItemV2>;

export const noticeBrief = z.object({ language: z.enum(BRIEF_LANGUAGES), bullets: z.array(z.object({ text: z.string() })).min(1).max(3), version: z.string() });

export const noticeAudience = z.object({
  level: z.object({ include: z.array(z.enum(AUDIENCE_LEVELS)) }),
  status: z.object({ include: z.array(z.enum(AUDIENCE_STATUSES)), exclude: z.array(z.enum(AUDIENCE_STATUSES)) }),
  version: z.string(),
});

const refContact = z.object({ value: z.string() });

export const noticeRefs = z.object({ links: z.array(z.object({ url: z.string(), domain: z.string() })), phones: z.array(refContact), emails: z.array(refContact), version: z.string() });

export type NoticeBrief = z.input<typeof noticeBrief>;
export type NoticeAudience = z.input<typeof noticeAudience>;
export type NoticeRefs = z.input<typeof noticeRefs>;
