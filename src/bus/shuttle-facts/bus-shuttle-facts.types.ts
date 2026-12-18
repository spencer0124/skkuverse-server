import type { AcademicPeriodName } from "../../calendar/calendar.types";
import type { DayPattern, PeriodKey, PublishedRun, ShuttleFacts } from "./bus-shuttle-facts.document";

/** WHY: a revision as read: its facts, or none when the mirror refused it, with its number to pass over it by. */
export type StoredRevision = { revision: number; facts: ShuttleFacts } | { revision: number | null; facts: null };

/** WHY: no revision yet, the newest revision the mirror reads, or revisions of which it reads none. */
export type SubjectFacts = { status: "unpublished" } | { status: "published"; revision: number; facts: ShuttleFacts } | { status: "refused" };

/** WHY: one period's patterns of one service. */
export interface ServicePeriod {
  period: PeriodKey;
  patterns: DayPattern[];
}

/** WHY: an unpublished service keeps its stored patterns; a refused one answers 503 rather than serve them. */
export type ServiceTimetables = { status: "unpublished" } | { status: "published"; dayOn(on: PeriodDate): PeriodDay } | { status: "refused" };

/** WHY: one read of every subject's served revision; a cache built from it keys on `revisionKey`. */
export interface ShuttleFactsSnapshot {
  revisionKey: string;
  timetablesOf(serviceId: string): ServiceTimetables;
}

export interface PeriodDate {
  date: string;
  weekday: number;
  academicPeriodName: AcademicPeriodName;
}

/** WHY: the date's academic period is a vacation or a semester, which names the period runs are carried from. */
export type PeriodClass = "vacation" | "semester";

/** WHY: the runs a date's period serves, those of the previous period of its class, none (one lies ahead), or none ever again. */
export type PeriodDay =
  | { kind: "posted" | "previous"; runs: PublishedRun[]; periodClass: PeriodClass }
  | { kind: "none" }
  | { kind: "ended" };
