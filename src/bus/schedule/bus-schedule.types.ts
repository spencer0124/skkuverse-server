import type { z } from "zod";
import type { CalendarDay } from "../../calendar/calendar.types";
import type { CalendarDate } from "../../shared/brand.types";
import type { ServiceConfigEntry } from "../bus.types";
import type { ScheduleContent, StoredServiceNotice } from "../schedule-content/bus-schedule-content.types";
import type { ContinuousDay, FixedTermDay, PeriodDate } from "../shuttle-facts/bus-shuttle-facts.types";
import type { ScheduleStopCatalog } from "../stops/bus-stops.types";
import type { BusOverrideDoc, BusScheduleDoc } from "./bus-schedule.document";
import type { weekQuery } from "./bus-schedule.schema";
import type { ScheduleDay, ScheduleEntry, ScheduleNotice } from "./bus-schedule.wire";

export type SuspendWindow = { invalid: true } | { invalid: false; resumeDate: string | null };

export interface PickedPattern<T> {
  pattern: T | undefined;
  conflicting: T[] | null;
}

export type PublishedDay = Exclude<ContinuousDay | FixedTermDay, { kind: "refused" }>;

export interface TimetableDay {
  display: "schedule" | "notPosted" | "upcoming" | "ended";
  entries: ScheduleEntry[];
  notices: ScheduleNotice[];
}

export interface DaySources {
  override: BusOverrideDoc | undefined;
  restDayLabel: string | null;
  timetable: TimetableDay | undefined;
  serviceNotices: readonly ScheduleNotice[];
}

export interface WeekRequest {
  serviceId: string;
  from: CalendarDate;
  serviceConfig: ServiceConfigEntry;
  content: ScheduleContent;
}

export type DayTimetables = { status: "unpublished"; patterns: readonly BusScheduleDoc[] } | { status: "published"; dayOn(on: PeriodDate): PublishedDay };

export interface ServiceDaySources {
  serviceConfig: ServiceConfigEntry;
  override: BusOverrideDoc | undefined;
  calendarDay: CalendarDay | null;
  timetables: DayTimetables;
  serviceNotices: readonly StoredServiceNotice[];
}

export interface ServiceDay {
  day: ScheduleDay;
  conflicting: BusScheduleDoc[] | null;
}

export interface OverrideIssue {
  path: Array<string | number>;
  message: string;
}

export type StopSequences = ScheduleStopCatalog["sequences"];

export type WeekQuery = z.output<typeof weekQuery>;
