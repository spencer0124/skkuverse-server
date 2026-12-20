import type { z } from "zod";
import type { ServiceConfigEntry } from "../bus.types";
import type { ScheduleContent, ServedTimetables } from "../schedule-content/bus-schedule-content.types";
import type { ContinuousDay, FixedTermDay } from "../shuttle-facts/bus-shuttle-facts.types";
import type { BusOverrideDoc, BusScheduleDoc } from "./bus-schedule.document";
import type { weekQuery } from "./bus-schedule.schema";
import type { ScheduleEntry, ScheduleNotice } from "./bus-schedule.wire";

export type SuspendWindow = { invalid: true } | { invalid: false; resumeDate: string | null };

export interface PickedPattern<T> {
  pattern: T | undefined;
  conflicting: T[] | null;
}

/** WHY: a day of a published timetable as the school's posting and the service's dates resolve it; a refused one answered 503 already. */
export type PublishedDay = Exclude<ContinuousDay | FixedTermDay, { kind: "refused" }>;

/** WHY: the state a date's timetable gives the day, its runs, and the notices it adds: the service's own come with `schedule` and `upcoming`, never with the others. */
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
