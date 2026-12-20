import moment from "moment-timezone";
import type { AcademicPeriodName } from "../../calendar/calendar.types";
import { t } from "../../infra/i18n";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";
import type { PublishedRun } from "../shuttle-facts/bus-shuttle-facts.document";
import { SCHOOL_SHUTTLE_POSTING_URL } from "./bus-schedule.constants";
import type { BusScheduleDoc } from "./bus-schedule.document";
import type { PublishedDay, TimetableDay } from "./bus-schedule.types";
import type { ScheduleEntry, ScheduleNotice } from "./bus-schedule.wire";

// WHY: one week serves every language, as its labels and the service notices do, which are Korean.
const WEEK_LANG = "ko";

export function toStoredTimetableDay(pattern: BusScheduleDoc | undefined): TimetableDay | undefined {
  if (!pattern) return undefined;
  return { display: "schedule", entries: pattern.entries, notices: [] };
}

// SEE: docs/decisions/0015-campus-shuttles.md ("D9. A day resolves from the term records")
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
  const startDay = moment.tz(start, "YYYY-MM-DD", KST_TIME_ZONE);
  return t("schedule.upcoming", WEEK_LANG)
    .replace("{month}", String(startDay.month() + 1))
    .replace("{day}", String(startDay.date()))
    .replace("{weekday}", startDay.toDate().toLocaleDateString("ko-KR", { weekday: "short", timeZone: KST_TIME_ZONE }));
}
