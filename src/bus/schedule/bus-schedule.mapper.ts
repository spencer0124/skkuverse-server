import moment from "moment-timezone";
import type { AcademicPeriodName, CalendarDay } from "../../calendar/calendar.types";
import { t } from "../../infra/i18n";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";
import type { PublishedRun } from "../shuttle-facts/bus-shuttle-facts.document";
import { SCHOOL_SHUTTLE_POSTING_URL } from "./bus-schedule.constants";
import type { BusScheduleDoc } from "./bus-schedule.document";
import { pickPattern, toDay, toNonOperatingDayLabel } from "./bus-schedule.rules";
import type { PublishedDay, ServiceDay, ServiceDaySources, TimetableDay } from "./bus-schedule.types";
import type { ScheduleEntry, ScheduleNotice } from "./bus-schedule.wire";

const DATE_FORMAT = "YYYY-MM-DD";
const WEEK_LANG = "ko";

export function toServiceDay(dateStr: string, sources: ServiceDaySources): ServiceDay {
  const { serviceConfig, override } = sources;
  const date = moment.tz(dateStr, DATE_FORMAT, KST_TIME_ZONE);
  const restDayLabel = !override && serviceConfig.respectsKoreanHolidays ? toNonOperatingDayLabel(knownCalendarDay(sources)) : null;
  const { timetable, conflicting } = override || restDayLabel ? { timetable: undefined, conflicting: null } : timetableOn(date, sources);
  const serviceNotices = sources.serviceNotices.map((n): ScheduleNotice => ({ ...n, source: "service" }));
  return { day: toDay(date, { override, restDayLabel, timetable, serviceNotices }), conflicting };
}

function knownCalendarDay({ calendarDay }: ServiceDaySources): CalendarDay {
  if (calendarDay === null) throw new Error("this service's day cannot be resolved without its calendar day");
  return calendarDay;
}

function timetableOn(date: moment.Moment, sources: ServiceDaySources): Pick<ServiceDay, "conflicting"> & { timetable: TimetableDay | undefined } {
  const { timetables } = sources;
  const [dateStr, weekday] = [date.format(DATE_FORMAT), date.isoWeekday()];
  if (timetables.status === "unpublished") {
    const { pattern, conflicting } = pickPattern(timetables.patterns, dateStr, weekday);
    return { timetable: toStoredTimetableDay(pattern), conflicting };
  }
  const { academicPeriodName } = knownCalendarDay(sources);
  return { timetable: toPublishedTimetableDay(timetables.dayOn({ date: dateStr, weekday, academicPeriodName })), conflicting: null };
}

export function toStoredTimetableDay(pattern: BusScheduleDoc | undefined): TimetableDay | undefined {
  if (!pattern) return undefined;
  return { display: "schedule", entries: pattern.entries, notices: [] };
}

export function toPublishedTimetableDay(day: PublishedDay): TimetableDay | undefined {
  switch (day.kind) {
    case "hidden":
      return undefined;
    case "posted":
      return day.runs.length === 0 ? undefined : { display: "schedule", entries: day.runs.map(toEntry), notices: [] };
    case "notPosted":
      return { display: "notPosted", entries: [], notices: [toNotPostedNotice(day.term)] };
    case "upcoming":
      return { display: "upcoming", entries: day.runs.map(toEntry), notices: [{ style: "info", text: toUpcomingText(day.start), source: "service" }] };
    case "ended":
      return { display: "ended", entries: [], notices: [{ style: "info", text: t("schedule.ended", WEEK_LANG), source: "service" }] };
  }
}

function toEntry({ time, routeType, busCount, notes, stopTimes }: PublishedRun, position: number): ScheduleEntry {
  return { index: position + 1, time, routeType, busCount, notes, stopTimes };
}

function toNotPostedNotice(term: AcademicPeriodName): ScheduleNotice {
  const termName = t(`schedule.term.${term.kind}`, WEEK_LANG).replace("{year}", String(term.year));
  const text = t("schedule.notPosted", WEEK_LANG).replace("{term}", termName);
  return { style: "info", text, source: "service", link: { actionType: "external", actionValue: SCHOOL_SHUTTLE_POSTING_URL } };
}

function toUpcomingText(start: string): string {
  const startDay = moment.tz(start, DATE_FORMAT, KST_TIME_ZONE);
  return t("schedule.upcoming", WEEK_LANG)
    .replace("{month}", String(startDay.month() + 1))
    .replace("{day}", String(startDay.date()))
    .replace("{weekday}", startDay.toDate().toLocaleDateString("ko-KR", { weekday: "short", timeZone: KST_TIME_ZONE }));
}
