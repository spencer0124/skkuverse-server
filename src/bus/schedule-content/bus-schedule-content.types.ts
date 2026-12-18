import type { CalendarDay } from "../../calendar/calendar.types";
import type { ServiceTimetables } from "../shuttle-facts/bus-shuttle-facts.types";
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

/** WHY: a service's published timetables, or none published; a refused subject answers 503 instead. */
export type ServedTimetables = Exclude<ServiceTimetables, { status: "refused" }>;

/** WHY: one snapshot of every dataset a timetable folds in, the published shuttle facts and the calendar it asks per
 * date; a cache built from it is keyed by `revisionKey`, which folds in the calendar's and the facts'. */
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

