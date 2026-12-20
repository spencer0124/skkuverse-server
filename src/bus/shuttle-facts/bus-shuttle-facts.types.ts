import type { AcademicPeriodName } from "../../calendar/calendar.types";
import type { DayPattern, PublishedRun, TermDates, TermFacts } from "./bus-shuttle-facts.document";

export interface ServedTerm {
  term: AcademicPeriodName;
  version: number;
  facts: TermFacts;
}

/** WHY: no term record yet, the newest version of each term the mirror reads with the terms it reads none of, or records it cannot tell apart. */
export type SubjectFacts =
  | { status: "unpublished" }
  | { status: "published"; terms: ServedTerm[]; refusedTerms: AcademicPeriodName[] }
  | { status: "refused" };

/** WHY: one service's slice of one served term: the posting's dates, when it states them, and the service's patterns. */
export interface ServiceTerm {
  term: AcademicPeriodName;
  dates: TermDates | null;
  patterns: DayPattern[];
}

/** WHY: what a service's days resolve from: its slice of each served term, and the terms with no readable version. */
export interface ServiceRecords {
  terms: readonly ServiceTerm[];
  refusedTerms: readonly AcademicPeriodName[];
}

export interface PeriodDate {
  date: string;
  weekday: number;
  academicPeriodName: AcademicPeriodName;
}

/** WHY: a term that no readable version holds answers 503 for its dates, never a timetable of another term. */
interface RefusedDay {
  kind: "refused";
}

/** WHY: a posted term lists no run on the day, so the day is left out. */
interface HiddenDay {
  kind: "hidden";
}

interface PostedDay {
  kind: "posted";
  runs: PublishedRun[];
}

/** WHY: a service that runs every term never ends; its term with no record yet is `notPosted`. */
export type ContinuousDay = PostedDay | HiddenDay | RefusedDay | { kind: "notPosted"; term: AcademicPeriodName };

/** WHY: a service that runs for the dates its posting states is `upcoming` before them and `ended` after; it is never `notPosted`. */
export type FixedTermDay = PostedDay | HiddenDay | RefusedDay | { kind: "upcoming"; start: string; runs: PublishedRun[] } | { kind: "ended" };

/** WHY: the operation is in the type, so a `continuous` service answers no `ended` day, and so no list can drop it. */
export type ServiceTimetables =
  | { status: "unpublished" }
  | { status: "published"; operation: "continuous"; dayOn(on: PeriodDate): ContinuousDay; isNotPosted(term: AcademicPeriodName): boolean }
  | { status: "published"; operation: "fixed-term"; dayOn(on: PeriodDate): FixedTermDay }
  | { status: "refused" };

/** WHY: one read of every subject's served terms; a cache built from it keys on `revisionKey`. */
export interface ShuttleFactsSnapshot {
  revisionKey: string;
  timetablesOf(serviceId: string): ServiceTimetables;
}
