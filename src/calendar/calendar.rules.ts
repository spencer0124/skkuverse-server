import type { CalendarDate } from "../shared/brand.types";
import { isCalendarDate } from "../shared/calendar-date.rules";
import { addCalendarDays, requireCalendarDate, toIsoWeekday, toMonday } from "../shared/calendar-date.util";
import {
  ACADEMIC_YEAR_FIRST_DAY,
  DAYS_BACK_TO_NEAREST_MONDAY,
  LEAP_YEAR,
  REST_DAY_YEARS,
  TERM_ONE_EARLIEST_DAY,
  TERM_TWO_ANCHOR_DAY,
  TERM_WEEKS,
} from "./calendar.constants";
import type { AcademicPeriod, AcademicPeriodKind, AcademicPeriodName, RestDays, Semester, Term } from "./calendar.types";

const LAST_WEEKDAY = 5;
const DAYS_PER_WEEK = 7;

const ANNUAL_KEY = /^\d{2}-\d{2}$/;
const EXACT_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isRestDayKey(key: string): boolean {
  if (ANNUAL_KEY.test(key)) return isCalendarDate(`${LEAP_YEAR}-${key}`);
  if (!EXACT_KEY.test(key) || !isCalendarDate(key)) return false;
  const year = Number(key.slice(0, 4));
  return year >= REST_DAY_YEARS.first && year <= REST_DAY_YEARS.last;
}

export function toRestDays(labelByKey: Readonly<Record<string, string>>): RestDays {
  const restDays: RestDays = { exact: new Map(), annual: new Map() };
  for (const [key, label] of Object.entries(labelByKey)) (ANNUAL_KEY.test(key) ? restDays.annual : restDays.exact).set(key, label);
  return restDays;
}

export function lookupRestDay(restDays: RestDays, dateStr: string): string | null {
  return restDays.exact.get(dateStr) ?? restDays.annual.get(dateStr.slice(5)) ?? null;
}

export function toAcademicYear(dateStr: string): number {
  const year = Number(dateStr.slice(0, 4));
  return dateStr.slice(5) >= ACADEMIC_YEAR_FIRST_DAY ? year : year - 1;
}

export function isSemesterPair(year: number, semesters: readonly Semester[]): boolean {
  const [termOne, termTwo] = semesters;
  return semesters.length === 2 && termOne?.term === 1 && termTwo?.term === 2 && isInOrderWithin(year, termOne, termTwo);
}

function isInOrderWithin(year: number, termOne: Semester, termTwo: Semester): boolean {
  const [first, next] = [`${year}-${ACADEMIC_YEAR_FIRST_DAY}`, `${year + 1}-${ACADEMIC_YEAR_FIRST_DAY}`];
  return first <= termOne.start && termOne.start <= termOne.end && termOne.end < termTwo.start && termTwo.start <= termTwo.end && termTwo.end < next;
}

export function toRuleSemesters(year: number, isPublicHoliday: (dateStr: string) => boolean): Semester[] {
  return [toRuleSemester(1, toTermOneStart(year, isPublicHoliday)), toRuleSemester(2, toTermTwoStart(year))];
}

export function toAcademicPeriod(dateStr: string, semesters: readonly Semester[], source: AcademicPeriod["source"]): AcademicPeriod {
  const semester = semesters.find(({ start, end }) => start <= dateStr && dateStr <= end);
  return semester ? { kind: "semester", term: semester.term, source } : { kind: "vacation", term: null, source };
}

const PERIOD_KINDS_OF_TERM: Readonly<Record<Term, { during: AcademicPeriodKind; after: AcademicPeriodKind }>> = {
  1: { during: "semester1", after: "summer" },
  2: { during: "semester2", after: "winter" },
};

export function toAcademicPeriodName(dateStr: string, semesters: readonly Semester[]): AcademicPeriodName {
  const year = toAcademicYear(dateStr);
  const begun = semesters.filter(({ start }) => start <= dateStr).at(-1);
  if (!begun) return { year: year - 1, kind: "winter" };
  const { during, after } = PERIOD_KINDS_OF_TERM[begun.term];
  return { year, kind: dateStr <= begun.end ? during : after };
}

const isWeekend = (date: CalendarDate): boolean => toIsoWeekday(date) > LAST_WEEKDAY;

function toTermOneStart(year: number, isPublicHoliday: (dateStr: string) => boolean): CalendarDate {
  let day = requireCalendarDate(`${year}-${TERM_ONE_EARLIEST_DAY}`);
  if (!isWeekend(day)) return day;
  while (isWeekend(day) || isPublicHoliday(day)) day = addCalendarDays(day, 1);
  return day;
}

function toTermTwoStart(year: number): CalendarDate {
  const anchor = requireCalendarDate(`${year}-${TERM_TWO_ANCHOR_DAY}`);
  const monday = toMonday(anchor);
  return toIsoWeekday(anchor) - 1 <= DAYS_BACK_TO_NEAREST_MONDAY ? monday : addCalendarDays(monday, DAYS_PER_WEEK);
}

function toRuleSemester(term: Term, start: CalendarDate): Semester {
  let end = addCalendarDays(start, TERM_WEEKS * DAYS_PER_WEEK - 1);
  while (isWeekend(end)) end = addCalendarDays(end, -1);
  return { term, start, end };
}
