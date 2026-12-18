import type { AcademicPeriodName } from "../../calendar/calendar.types";

export type RunBasis = "posted" | "previous";

export interface PublishedRun {
  time: string;
  routeType: string;
  busCount: number;
  notes: string | null;
  stopTimes: Array<string | null>;
  basis: RunBasis;
}

/** WHY: isoWeekday numbers, 1 (Monday) to 7; a day is in at most one pattern of a timetable. */
export interface DayPattern {
  days: number[];
  runs: PublishedRun[];
}

export interface Timetable {
  service: string;
  patterns: DayPattern[];
}

/** WHY: an academic period takes its dates from the calendar; a dated one states its own, both days included. */
export type PeriodKey = ({ type: "academic" } & AcademicPeriodName) | { type: "dated"; start: string; end: string };

export interface PublishedPeriod {
  period: PeriodKey;
  label: string | null;
  timetables: Timetable[];
}

export interface ShuttleService {
  id: string;
  boarding: Array<{ routeType: string | null; place: string }>;
  fare: string | null;
  hours: Array<{ label: string; text: string }>;
}

export interface ShuttleFacts {
  services: ShuttleService[];
  periods: PublishedPeriod[];
  contacts: Array<{ label: string; phone: string }>;
}

// CONTRACT(skkuverse-crawler): `PublishedRevision` of skkuverse-crawler/py/src/skkuverse_crawler/modules/content/models.py, one
// document of `content_revisions` in the bus database, inserted once and never changed; the subject's highest revision
// is live. The fields this server reads.
export interface ShuttleRevisionDoc {
  subject: string;
  revision: number;
  facts: ShuttleFacts;
}
