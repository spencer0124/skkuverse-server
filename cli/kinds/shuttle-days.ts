import { parseEach } from "../../src/shared/zod-list.util";
import { SERVICE_CONFIG } from "../../src/bus/bus.constants";
import type { ServiceContent } from "../../src/bus/schedule-content/bus-schedule-content.schema";
import type { BusOverrideDoc, BusScheduleDoc } from "../../src/bus/schedule/bus-schedule.document";
import { toServiceDay } from "../../src/bus/schedule/bus-schedule.mapper";
import { toSuspendedDay } from "../../src/bus/schedule/bus-schedule.rules";
import { busScheduleDoc } from "../../src/bus/schedule/bus-schedule.schema";
import type { DayTimetables, PublishedDay } from "../../src/bus/schedule/bus-schedule.types";
import type { ScheduleDay } from "../../src/bus/schedule/bus-schedule.wire";
import { SERVICE_IDS_BY_SUBJECT } from "../../src/bus/shuttle-facts/bus-shuttle-facts.constants";
import type { PublishedRun, StoredTermVersion } from "../../src/bus/shuttle-facts/bus-shuttle-facts.document";
import { toServiceTimetables, toSubjectId } from "../../src/bus/shuttle-facts/bus-shuttle-facts.mapper";
import { toSubjectFacts } from "../../src/bus/shuttle-facts/bus-shuttle-facts.rules";
import { storedTermVersion, toRefusedTermVersion } from "../../src/bus/shuttle-facts/bus-shuttle-facts.schema";
import type { ContinuousDay, FixedTermDay, SubjectFacts } from "../../src/bus/shuttle-facts/bus-shuttle-facts.types";
import { toCalendarDay } from "../../src/calendar/calendar.mapper";
import { toRestDays } from "../../src/calendar/calendar.rules";
import { academicCalendarDoc, publicHolidaysDoc } from "../../src/calendar/calendar.schema";
import type { AcademicPeriodKind, AcademicPeriodName, CalendarDay } from "../../src/calendar/calendar.types";
import { toKstDate } from "../../src/shared/kst-date.util";
import { refuse } from "../output/answer";
import type { World } from "./kind";

const BUS_DATABASE = "MONGO_DB_NAME_BUS_CAMPUS";

export const SERVICE_IDS = Object.keys(SERVICE_CONFIG);

export interface ShuttleDay {
  /** The day with no exception stored. */
  usual: ScheduleDay;
  /** The day as riders see it now. */
  shown: ScheduleDay;
}

const idOf = (document: unknown): string => String((document as { _id?: unknown })._id);

export const contentOf = async (serviceId: string, world: World): Promise<ServiceContent> =>
  ((await world.value(`shuttle-notice/${serviceId}`)) as ServiceContent | null) ?? { notices: [], suspend: null };

async function calendarDayOf(date: string, world: World): Promise<CalendarDay> {
  const yearly = date.slice("YYYY-".length);
  const [holidays, years, onDate, onYearly] = await Promise.all([
    world.documents({ database: BUS_DATABASE, collection: "public_holidays" }, {}),
    world.documents({ database: "MONGO_NOTICES_DB_NAME", collection: "academic_calendars" }, {}),
    world.value(`rest-day/${date}`),
    world.value(`rest-day/${yearly}`),
  ]);
  const labels = { [date]: onDate, [yearly]: onYearly };
  const restDays = toRestDays(Object.fromEntries(Object.entries(labels).filter((entry): entry is [string, string] => typeof entry[1] === "string")));
  return toCalendarDay(date, {
    restDays,
    academicYears: parseEach(years, academicCalendarDoc, idOf).valid,
    publicHolidayYears: parseEach(holidays, publicHolidaysDoc, idOf).valid,
  }).day;
}

function toStoredTermVersion(document: unknown): StoredTermVersion {
  const { success, data } = storedTermVersion.safeParse(document);
  return success ? { term: data.term, version: data.version, facts: data.facts } : toRefusedTermVersion(document);
}

async function publishedFacts(world: World): Promise<Map<string, SubjectFacts>> {
  const subjects = Object.keys(SERVICE_IDS_BY_SUBJECT);
  const stored = await world.documents({ database: BUS_DATABASE, collection: "content_terms" }, { subject: { $in: subjects } });
  const newestFirst = [...stored].sort((a, b) => Number(b.version) - Number(a.version));
  return new Map(subjects.map((subject) => [subject, toSubjectFacts(newestFirst.filter((term) => term.subject === subject).map(toStoredTermVersion))]));
}

const unreadable = (serviceId: string) =>
  refuse({ why: `the published timetable of ${serviceId} cannot be read, and the server shows none either, so its day is unknown; it must be published again first` });

function servedDay(serviceId: string, day: ContinuousDay | FixedTermDay): PublishedDay {
  if (day.kind === "refused") throw unreadable(serviceId);
  return day;
}

function timetablesOf(serviceId: string, facts: ReadonlyMap<string, SubjectFacts>, patterns: readonly BusScheduleDoc[]): DayTimetables {
  const timetables = toServiceTimetables(serviceId, facts);
  if (timetables.status === "refused") throw unreadable(serviceId);
  if (timetables.status === "unpublished") return { status: "unpublished", patterns: patterns.filter((pattern) => pattern.serviceId === serviceId) };
  return { status: "published", dayOn: (on) => servedDay(serviceId, timetables.dayOn(on)) };
}

const PERIODS_OF_A_YEAR: readonly AcademicPeriodKind[] = ["semester1", "summer", "semester2", "winter"];

const rankOf = ({ year, kind }: AcademicPeriodName): number => year * PERIODS_OF_A_YEAR.length + PERIODS_OF_A_YEAR.indexOf(kind);

export interface PublishedTerm {
  term: string;
  runs: PublishedRun[];
}

/** What the school has published for a service and is not over yet, the nearest term first; nothing when the server cannot read it either. */
export async function publishedTermsOf(serviceId: string, world: World): Promise<PublishedTerm[]> {
  const subject = (await publishedFacts(world)).get(toSubjectId(serviceId) ?? "");
  const terms = (subject?.status === "published" ? subject.terms : []).filter(({ facts }) => facts.services.some(({ id }) => id === serviceId));
  if (terms.length === 0) return [];
  const today = toKstDate(world.now);
  const current = terms.some(({ facts }) => facts.dates === null) ? (await calendarDayOf(today, world)).academicPeriodName : null;
  return terms
    .filter(({ term, facts }) => (facts.dates === null ? current !== null && rankOf(term) >= rankOf(current) : facts.dates.end >= today))
    .sort((a, b) => rankOf(a.term) - rankOf(b.term))
    .map(({ term, facts }) => ({
      term: `${term.year} ${term.kind}`,
      runs: facts.services.filter(({ id }) => id === serviceId).flatMap(({ timetable }) => timetable.flatMap(({ runs }) => runs)),
    }));
}

/** Each service's day, worked out from what the server reads and with its own rules. */
export async function shuttleDaysOn(date: string, overrides: readonly BusOverrideDoc[], world: World): Promise<Array<{ serviceId: string } & ShuttleDay>> {
  const [calendarDay, facts, stored] = await Promise.all([calendarDayOf(date, world), publishedFacts(world), world.documents({ database: BUS_DATABASE, collection: "bus_schedules" }, {})]);
  const patterns = parseEach(stored, busScheduleDoc, idOf).valid;
  return Promise.all(
    Object.entries(SERVICE_CONFIG).map(async ([serviceId, serviceConfig]) => {
      const { notices: serviceNotices, suspend } = await contentOf(serviceId, world);
      const sources = { serviceConfig, calendarDay, timetables: timetablesOf(serviceId, facts, patterns), serviceNotices };
      const dayWith = (override: BusOverrideDoc | undefined): ScheduleDay => toSuspendedDay(toServiceDay(date, { ...sources, override }).day, suspend);
      return { serviceId, usual: dayWith(undefined), shown: dayWith(overrides.find((each) => each.serviceId === serviceId)) };
    }),
  );
}
