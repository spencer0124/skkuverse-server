import { z } from "zod";
import { linkAction } from "../../shared/link-action.wire";

export const scheduleNotice = z.object({
  style: z.string(),
  text: z.string(),
  /** "service" for the service's own notice, "override" for one a date override carries. */
  source: z.string().optional(),
  /** Where a tap on the notice goes, on a service whose term the school has not posted: the page it posts on. */
  link: linkAction.optional(),
});

export const scheduleEntry = z.object({
  index: z.int().optional(),
  time: z.string().optional(),
  routeType: z.string().optional(),
  busCount: z.int().optional(),
  notes: z.string().nullable().optional(),
  stopTimes: z.array(z.string().nullable()).optional(),
  eta: z.object({ source: z.string(), updatedAt: z.iso.datetime() }).optional(),
});

export const scheduleDay = z.object({
  date: z.string(),
  dayOfWeek: z.int(),
  /**
   * An open enum, the one state the app renders and never works out: "schedule" (runs), "noService" (a day off, `label` says why),
   * "notPosted" (the school has not posted this term; the notice says so and links its page), "upcoming" (the service starts
   * later; runs and a notice with the start date), "ended" (the service is over).
   */
  display: z.string(),
  label: z.string().nullable().optional(),
  notices: z.array(scheduleNotice),
  schedule: z.array(scheduleEntry),
});

/** The deprecated week view; installed builds before the smart view still call it. */
export const scheduleWeek = z.object({
  serviceId: z.string(),
  requestedFrom: z.string().nullable(),
  from: z.string(),
  days: z.array(scheduleDay),
});

export const smartSchedule = z.object({
  serviceId: z.string(),
  status: z.enum(["active", "suspended", "noData"]),
  resumeDate: z.string().optional(),
  from: z.string().nullable(),
  selectedDate: z.string().nullable(),
  days: z.array(scheduleDay),
  /** The localized reason, on a status other than active. */
  message: z.string().optional(),
});

export type ScheduleNotice = z.input<typeof scheduleNotice>;
export type ScheduleEntry = z.input<typeof scheduleEntry>;
export type ScheduleDay = z.input<typeof scheduleDay>;
export type ScheduleWeek = z.input<typeof scheduleWeek>;
export type SmartSchedule = z.input<typeof smartSchedule>;
