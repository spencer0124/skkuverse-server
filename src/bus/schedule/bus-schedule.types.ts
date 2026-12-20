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
  from: string;
  serviceConfig: ServiceConfigEntry;
  content: ScheduleContent;
}

export interface WeekSources extends Omit<WeekRequest, "from"> {
  timetables: ServedTimetables;
  patterns: readonly BusScheduleDoc[];
  serviceNotices: readonly ScheduleNotice[];
}

export type WeekQuery = z.output<typeof weekQuery>;
