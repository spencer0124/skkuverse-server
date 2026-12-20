import type { AcademicPeriodName } from "../../calendar/calendar.types";

export interface PublishedRun {
  time: string;
  routeType: string;
  busCount: number;
  notes: string | null;
  stopTimes: Array<string | null>;
}

export interface DayPattern {
  days: number[];
  runs: PublishedRun[];
}

export interface TermDates {
  start: string;
  end: string;
}

export interface TermService {
  id: string;
  boarding: Array<{ routeType: string | null; place: string }>;
  fare: string | null;
  hours: Array<string | { label: string; text: string }>;
  notes: string[];
  timetable: DayPattern[];
}

export interface TermFacts {
  title: string;
  dates: TermDates | null;
  services: TermService[];
  contacts: Array<{ label: string; phone: string }>;
  notes: string[];
}

export interface TermVersionDoc {
  subject: string;
  term: AcademicPeriodName;
  version: number;
  facts: TermFacts;
}

export interface IdentifiedTermVersion {
  term: AcademicPeriodName;
  version: number;
  facts: TermFacts | null;
}

export type StoredTermVersion = IdentifiedTermVersion | { term: null; version: null; facts: null };
