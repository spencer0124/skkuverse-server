import { lookupKoreanPublicHoliday, toHolidayYear } from "../shared/korean-public-holiday.util";
import type { AcademicCalendarDoc, PublicHolidaysDoc, StoredCalendar } from "./calendar.document";
import { lookupRestDay, toAcademicPeriod, toAcademicPeriodName, toAcademicYear, toRuleSemesters } from "./calendar.rules";
import type { PublicHolidayAnswer, ResolvedCalendarDay, RestDays, RuledYear, SchoolRestDay } from "./calendar.types";

const CLASS_DAY_COUNT = /\s*\(수업일수[^)]*\)/g;

export function toSchoolRestDayLabel(title: string): string {
  return title.replace(CLASS_DAY_COUNT, "").trim();
}

export function lookupPublicHoliday(dateStr: string, storedYears: readonly PublicHolidaysDoc[]): PublicHolidayAnswer {
  const year = toHolidayYear(dateStr);
  const stored = storedYears.find((doc) => doc._id === year);
  if (!stored) return { name: lookupKoreanPublicHoliday(dateStr), ruledYear: year };
  return { name: stored.holidays.find((holiday) => holiday.date === dateStr)?.name ?? null, ruledYear: null };
}

export function toCalendarDay(dateStr: string, { restDays, academicYears, publicHolidayYears }: StoredCalendar): ResolvedCalendarDay {
  const ruledYears: RuledYear[] = [];
  const publicHolidayOn = (day: string): string | null => {
    const { name, ruledYear } = lookupPublicHoliday(day, publicHolidayYears);
    if (ruledYear !== null) ruledYears.push({ ruled: "publicHolidays", year: ruledYear });
    return name;
  };
  const publicHoliday = publicHolidayOn(dateStr);
  const academicYear = toAcademicYear(dateStr);
  const crawled = academicYears.find(({ year }) => year === academicYear);
  if (!crawled) ruledYears.push({ ruled: "semesters", year: academicYear });
  const semesters = crawled ? crawled.semesters : toRuleSemesters(academicYear, (day) => publicHolidayOn(day) !== null);
  const day = {
    date: dateStr,
    publicHoliday,
    schoolRestDay: toSchoolRestDay(dateStr, restDays, crawled),
    academicPeriod: toAcademicPeriod(dateStr, semesters, crawled ? "crawled" : "rule"),
    academicPeriodName: toAcademicPeriodName(dateStr, semesters),
  };
  return { day, ruledYears };
}

function toSchoolRestDay(dateStr: string, restDays: RestDays, crawled: AcademicCalendarDoc | undefined): SchoolRestDay | null {
  const datasetLabel = lookupRestDay(restDays, dateStr);
  if (datasetLabel !== null) return { label: datasetLabel, source: "dataset" };
  const crawledRow = crawled?.restDays.find((row) => row.date === dateStr);
  return crawledRow ? { label: toSchoolRestDayLabel(crawledRow.title), source: "crawled" } : null;
}
