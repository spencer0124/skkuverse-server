import type { z } from "zod";
import type { ServiceConfigEntry } from "../bus.types";
import type { ScheduleContent, ServedTimetables } from "../schedule-content/bus-schedule-content.types";
import type { BusOverrideDoc, BusScheduleDoc } from "./bus-schedule.document";
import type { weekQuery } from "./bus-schedule.schema";
import type { ScheduleEntry, ScheduleNotice } from "./bus-schedule.wire";

export type SuspendWindow = { invalid: true } | { invalid: false; resumeDate: string | null };

export interface PickedPattern<T> {
  pattern: T | undefined;
  conflicting: T[] | null;
}

/** WHY: the runs a date's timetable serves, and the notices it adds to the service's own. */
export interface TimetableDay {
  entries: ScheduleEntry[];
  notices: ScheduleNotice[];
}

export interface DaySources {
  override: BusOverrideDoc | undefined;
  restDayLabel: string | null;
  timetable: TimetableDay | undefined;
  serviceNotices: readonly ScheduleNotice[];
  config: ServiceConfigEntry;
}

/** WHY: one week of one service, resolved over one snapshot of the schedule content. */
export interface WeekRequest {
  serviceId: string;
  from: string;
  serviceConfig: ServiceConfigEntry;
  content: ScheduleContent;
}

/** WHY: what each day of one week of one service is resolved from. */
export interface WeekSources extends Omit<WeekRequest, "from"> {
  timetables: ServedTimetables;
  patterns: readonly BusScheduleDoc[];
  serviceNotices: readonly ScheduleNotice[];
}

export type WeekQuery = z.output<typeof weekQuery>;
