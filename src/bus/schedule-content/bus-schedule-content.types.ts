import type { AcademicPeriodName, CalendarDay } from "../../calendar/calendar.types";
import type { ContinuousDay, FixedTermDay, PeriodDate } from "../shuttle-facts/bus-shuttle-facts.types";
import type { ServiceContent } from "./bus-schedule-content.schema";

export interface ServiceNoticesRevision {
  revision: number;
  services: Record<string, ServiceContent>;
}

export interface DatasetLogEvents {
  dataset: string;
  missing: string;
  invalid: string;
}

export type StoredServiceNotice = ServiceContent["notices"][number];

export type SuspendDates = NonNullable<ServiceContent["suspend"]>;

type Served<Day extends { kind: string }> = Exclude<Day, { kind: "refused" }>;

export type ServedTimetables =
  | { status: "unpublished" }
  | { status: "published"; operation: "continuous"; dayOn(on: PeriodDate): Served<ContinuousDay>; isNotPosted(term: AcademicPeriodName): boolean }
  | { status: "published"; operation: "fixed-term"; dayOn(on: PeriodDate): Served<FixedTermDay> };

export interface ScheduleContent {
  revisionKey: string;
  dayOf(dateStr: string): Promise<CalendarDay>;
  timetablesOf(serviceId: string): ServedTimetables;
  noticesOf(serviceId: string): readonly StoredServiceNotice[];
  suspendOf(serviceId: string): SuspendDates | null;
}

export interface BusServiceReference {
  dataset: "busServices";
  id: string;
  path: Array<string | number>;
}

