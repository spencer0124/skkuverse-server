import type { AcademicPeriodName } from "../../calendar/calendar.types";
import type { DayPattern, PublishedRun, TermDates, TermFacts } from "./bus-shuttle-facts.document";

export interface ServedTerm {
  term: AcademicPeriodName;
  version: number;
  facts: TermFacts;
}

export type SubjectFacts =
  | { status: "unpublished" }
  | { status: "published"; terms: ServedTerm[]; refusedTerms: AcademicPeriodName[] }
  | { status: "refused" };

export interface ServiceTerm {
  term: AcademicPeriodName;
  dates: TermDates | null;
  patterns: DayPattern[];
}

export interface ServiceRecords {
  terms: readonly ServiceTerm[];
  refusedTerms: readonly AcademicPeriodName[];
}

export interface PeriodDate {
  date: string;
  weekday: number;
  academicPeriodName: AcademicPeriodName;
}

interface RefusedDay {
  kind: "refused";
}

interface HiddenDay {
  kind: "hidden";
}

interface PostedDay {
  kind: "posted";
  runs: PublishedRun[];
}

export type ContinuousDay = PostedDay | HiddenDay | RefusedDay | { kind: "notPosted"; term: AcademicPeriodName };

export type FixedTermDay = PostedDay | HiddenDay | RefusedDay | { kind: "upcoming"; start: string; runs: PublishedRun[] } | { kind: "ended" };

export type ServiceTimetables =
  | { status: "unpublished" }
  | { status: "published"; operation: "continuous"; dayOn(on: PeriodDate): ContinuousDay; isNotPosted(term: AcademicPeriodName): boolean }
  | { status: "published"; operation: "fixed-term"; dayOn(on: PeriodDate): FixedTermDay }
  | { status: "refused" };

export interface ShuttleFactsSnapshot {
  revisionKey: string;
  timetablesOf(serviceId: string): ServiceTimetables;
}
