import { z } from "zod";
import { SERVICE_NOTICE_STYLES } from "./bus-schedule-content.constants";
import { isCalendarDate } from "../../shared/calendar-date.util";
import type { StoredServiceNotices } from "./bus-schedule-content.document";

const calendarDate = z.string().refine(isCalendarDate, { error: "must be a calendar date, YYYY-MM-DD" });

const serviceNotice = z.strictObject({ style: z.enum(SERVICE_NOTICE_STYLES), text: z.string().min(1) });

const suspendWindow = z
  .strictObject({ from: calendarDate, until: calendarDate })
  .refine(({ from, until }) => !isCalendarDate(from) || !isCalendarDate(until) || from <= until, { path: ["until"], error: "until must not be before from" });

const serviceContent = z.strictObject({ notices: z.array(serviceNotice), suspend: suspendWindow.nullable() });

export const busServiceNoticesDataset = z.strictObject({ services: z.record(z.string(), serviceContent) });

export type BusServiceNotices = z.output<typeof busServiceNoticesDataset>;

export type ServiceContent = z.output<typeof serviceContent>;

export const storedServiceNotices = z.object({ revision: z.int().positive(), data: busServiceNoticesDataset }) satisfies z.ZodType<StoredServiceNotices>;

