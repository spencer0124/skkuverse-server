import type { AcademicPeriodName } from "../../calendar/calendar.types";

export interface PublishedRun {
  time: string;
  routeType: string;
  busCount: number;
  notes: string | null;
  stopTimes: Array<string | null>;
}

/** WHY: isoWeekday numbers, 1 (Monday) to 7; a day is in at most one pattern of a timetable. */
export interface DayPattern {
  days: number[];
  runs: PublishedRun[];
}

/** WHY: both days included, YYYY-MM-DD; the posting states them only for a service that runs for its dates. */
export interface TermDates {
  start: string;
  end: string;
}

export interface TermService {
  id: string;
  boarding: Array<{ routeType: string | null; place: string }>;
  fare: string | null;
  hours: Array<{ label: string; text: string }>;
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

// CONTRACT(skkuverse-crawler): `TermVersion` of skkuverse-crawler/py/src/skkuverse_crawler/modules/content/models.py, one
// document of `content_terms` in the bus database, inserted once and never changed; the highest `version` of a subject's
// term is the one served. The fields this server reads.
export interface TermVersionDoc {
  subject: string;
  term: AcademicPeriodName;
  version: number;
  facts: TermFacts;
}

/** WHY: a term version as read: its facts, or none when the mirror refused it, with the term and number to pass over it by. */
export interface IdentifiedTermVersion {
  term: AcademicPeriodName;
  version: number;
  facts: TermFacts | null;
}

/** WHY: a document whose term or number cannot be read has neither, so nothing says which term it belonged to. */
export type StoredTermVersion = IdentifiedTermVersion | { term: null; version: null; facts: null };
