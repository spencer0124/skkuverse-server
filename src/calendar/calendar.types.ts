export interface PublicHoliday {
  date: string;
  name: string;
}

export interface RestDays {
  exact: Map<string, string>;
  annual: Map<string, string>;
}

export interface RestDaysRevision {
  revision: number;
  restDays: RestDays;
}

export type Term = 1 | 2;

export interface Semester {
  term: Term;
  start: string;
  end: string;
}

export interface AcademicPeriod {
  kind: "semester" | "vacation";
  term: Term | null;
  source: "crawled" | "rule";
}

export type AcademicPeriodKind = "semester1" | "summer" | "semester2" | "winter";

export interface AcademicPeriodName {
  year: number;
  kind: AcademicPeriodKind;
}

export interface SchoolRestDay {
  label: string;
  source: "dataset" | "crawled";
}

export interface CalendarDay {
  date: string;
  publicHoliday: string | null;
  schoolRestDay: SchoolRestDay | null;
  academicPeriod: AcademicPeriod;
  academicPeriodName: AcademicPeriodName;
}

export interface PublicHolidayAnswer {
  name: string | null;
  ruledYear: number | null;
}

export interface RuledYear {
  ruled: "publicHolidays" | "semesters";
  year: number;
}

export interface ResolvedCalendarDay {
  day: CalendarDay;
  ruledYears: RuledYear[];
}

export interface CalendarSnapshot {
  revisionKey: string;
  dayOf(dateStr: string): Promise<CalendarDay>;
}
