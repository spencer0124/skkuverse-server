import { z } from "zod";
import { SERVICE_NOTICE_STYLES } from "./bus-schedule-content.constants";
import { isCalendarDate } from "../../shared/calendar-date.rules";
import type { StoredServiceNotices } from "./bus-schedule-content.document";

const calendarDate = z.string().refine(isCalendarDate, { error: "must be a calendar date, YYYY-MM-DD" });

const serviceNotice = z.strictObject({
  style: z.enum(SERVICE_NOTICE_STYLES).describe("The icon and color; ai is for arrival estimates"),
  text: z.string().min(1).describe("Shown above every day's timetable; the first notice is the banner, and the one about arrival estimates (ai) stays last. In Korean, the one language it has, and there until you delete it"),
});

const suspendWindow = z
  .strictObject({ from: calendarDate.describe("First day without the service, YYYY-MM-DD"), until: calendarDate.describe("Last day without it; the page says it runs again the day after") })
  .refine(({ from, until }) => !isCalendarDate(from) || !isCalendarDate(until) || from <= until, { path: ["until"], error: "until must not be before from" });

const serviceContent = z.strictObject({ notices: z.array(serviceNotice), suspend: suspendWindow.nullable().describe("null while the service runs; a period hides every timetable, notice and special day in it, and the page says by itself that the service is suspended and when it runs again. The days before it that the page still shows lose their arrival estimates at once; set it back to null to end it early") });

export const busServiceNoticesDataset = z.strictObject({ services: z.record(z.string(), serviceContent) });

export type BusServiceNotices = z.output<typeof busServiceNoticesDataset>;

export type ServiceContent = z.output<typeof serviceContent>;

export const storedServiceNotices = z.object({ revision: z.int().positive(), data: busServiceNoticesDataset }) satisfies z.ZodType<StoredServiceNotices>;

