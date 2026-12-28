import type { CalendarDay } from "../../calendar/calendar.types";
import type { CalendarDate } from "../../shared/brand.types";
import { CALENDAR_DATE_FORMAT } from "../../shared/calendar-date.constants";
import { isCalendarDate } from "../../shared/calendar-date.rules";
import { addCalendarYears, parseCalendarDate, requireCalendarDate, toIsoWeekday } from "../../shared/calendar-date.util";
import { formatKstStamp, toKstDate, toKstDayBounds } from "../../shared/kst-date.util";
import type { SequenceStop } from "../stops/bus-stops.types";
import type { BusOverrideDoc, BusScheduleDoc } from "./bus-schedule.document";
import type { DaySources, OverrideIssue, PickedPattern, ServiceDaySources, StopSequences, SuspendWindow, TimetableDay } from "./bus-schedule.types";
import type { ScheduleDay, ScheduleEntry, ScheduleNotice } from "./bus-schedule.wire";

// date-holidays hangs on an invalid date or a far year, so the week view answers a real date within a year of today (KST).
export function isWeekStartInRange(from: string, now: Date): boolean {
  const day = parseCalendarDate(from);
  const today = toKstDate(now);
  return day !== null && day >= addCalendarYears(today, -1) && day <= addCalendarYears(today, 1);
}

export function toNonOperatingDayLabel({ schoolRestDay, publicHoliday }: Pick<CalendarDay, "schoolRestDay" | "publicHoliday">): string | null {
  if (schoolRestDay?.source === "dataset") return schoolRestDay.label;
  return publicHoliday || schoolRestDay?.label || null;
}

const SELECTABLE_DISPLAYS: readonly string[] = ["schedule", "upcoming", "notPosted", "ended"];

export function isSelectable(day: ScheduleDay): boolean {
  return SELECTABLE_DISPLAYS.includes(day.display) || (day.display === "noService" && day.notices.length > 0);
}

export function hasPatternEnded(pattern: Pick<BusScheduleDoc, "effectiveUntil">, dateStr: string): boolean {
  return pattern.effectiveUntil !== undefined && pattern.effectiveUntil < dateStr;
}

export function isPatternInEffect(pattern: BusScheduleDoc, dateStr: string, dayOfWeek: number): boolean {
  return pattern.days.includes(dayOfWeek) && (pattern.effectiveFrom === undefined || pattern.effectiveFrom <= dateStr) && !hasPatternEnded(pattern, dateStr);
}

export function pickPattern(patterns: readonly BusScheduleDoc[], dateStr: string, dayOfWeek: number): PickedPattern<BusScheduleDoc> {
  const applying = patterns.filter((p) => isPatternInEffect(p, dateStr, dayOfWeek));
  if (applying.length <= 1) return { pattern: applying[0], conflicting: null };
  const sorted = [...applying].sort(
    (a, b) => (b.effectiveFrom ?? "").localeCompare(a.effectiveFrom ?? "") || a.patternId.localeCompare(b.patternId),
  );
  return { pattern: sorted[0], conflicting: sorted };
}

export function needsCalendarDay({ override, serviceConfig, timetables }: Omit<ServiceDaySources, "calendarDay">): boolean {
  return !override && (serviceConfig.respectsKoreanHolidays === true || timetables.status === "published");
}

function overrideDay(override: BusOverrideDoc, serviceNotices: readonly ScheduleNotice[]): Omit<ScheduleDay, "date" | "dayOfWeek"> {
  const notices = override.notices.map((n): ScheduleNotice => ({ ...n, source: "override" }));
  if (override.type === "noService") return { display: "noService", label: override.label, notices, schedule: [] };
  const schedule = override.entries.map((entry, position) => ({ ...(entry.index === undefined && { index: position + 1 }), ...entry }));
  return { display: "schedule", label: override.label, notices: [...serviceNotices, ...notices], schedule };
}

export function toDay(date: CalendarDate, sources: DaySources): ScheduleDay {
  const { override, restDayLabel, timetable, serviceNotices } = sources;
  const head = { date, dayOfWeek: toIsoWeekday(date) };
  if (override) {
    const { display, label, notices, schedule } = overrideDay(override, serviceNotices);
    return { ...head, display, label, notices, schedule };
  }
  if (restDayLabel) return { ...head, display: "noService", label: restDayLabel, notices: [], schedule: [] };
  if (timetable) return { ...head, display: timetable.display, label: null, notices: toTimetableNotices(timetable, serviceNotices), schedule: timetable.entries };
  return { ...head, display: "hidden", label: null, notices: [], schedule: [] };
}

function toTimetableNotices({ display, notices }: TimetableDay, serviceNotices: readonly ScheduleNotice[]): ScheduleNotice[] {
  return display === "schedule" || display === "upcoming" ? [...serviceNotices, ...notices] : notices;
}

// Not addCalendarDays: a break until 9999-12-31 resumes in the year 10000, which no CalendarDate holds.
const toNextDate = (date: CalendarDate): string => formatKstStamp(toKstDayBounds(date).endsAt, CALENDAR_DATE_FORMAT);

export function toSuspendWindow(suspend: unknown, today: CalendarDate): SuspendWindow | null {
  if (!suspend || typeof suspend !== "object") return null;
  const { from, until } = suspend as { from?: string; until?: string };
  if (!from || !until) return null;
  const [fromDate, untilDate] = [parseCalendarDate(from), parseCalendarDate(until)];
  if (fromDate === null || untilDate === null || fromDate > untilDate) return { invalid: true };
  const isSuspended = fromDate <= today && today <= untilDate;
  return { invalid: false, resumeDate: isSuspended ? toNextDate(untilDate) : null };
}

export function toResumeDate(suspend: unknown, on: CalendarDate): string | null {
  const window = toSuspendWindow(suspend, on);
  return !window || window.invalid ? null : window.resumeDate;
}

export function firstSelectableDate(days: readonly ScheduleDay[], fromIndex: number): string | null {
  return days.slice(fromIndex).find(isSelectable)?.date ?? null;
}

export function toSuspendedDay(day: ScheduleDay, suspend: unknown): ScheduleDay {
  if (toResumeDate(suspend, requireCalendarDate(day.date)) === null) return day;
  return { ...day, display: "noService", label: null, notices: [], schedule: [] };
}

export function toOverrideDateIssues(date: string, { now, suspend }: { now: Date; suspend: unknown }): OverrideIssue[] {
  if (!isCalendarDate(date)) return [{ path: ["date"], message: `${date} is not a calendar date, YYYY-MM-DD` }];
  const today = toKstDate(now);
  const resumeDate = toResumeDate(suspend, date);
  const messages = [
    ...(date < today ? [`${date} is before today ${today} (KST)`] : []),
    ...(resumeDate === null ? [] : [`${date} is never shown: the service is suspended until it resumes on ${resumeDate}`]),
  ];
  return messages.map((message) => ({ path: ["date"], message }));
}

export function needsStopTimes(serviceId: string, sequences: StopSequences): boolean {
  return Object.hasOwn(sequences, serviceId);
}

export function toStopTimesIssues({ serviceId, entries = [] }: Pick<BusOverrideDoc, "serviceId" | "entries">, sequences: StopSequences): OverrideIssue[] {
  const byRouteType = needsStopTimes(serviceId, sequences) ? sequences[serviceId] : undefined;
  return entries.flatMap(({ routeType = "", stopTimes }, position) => {
    if (byRouteType === undefined && stopTimes === undefined) return [];
    const sequence = byRouteType && Object.hasOwn(byRouteType, routeType) ? byRouteType[routeType] : undefined;
    const message = sequence ? toStopTimesMismatch(stopTimes, sequence) : `bus-stops holds no stop sequence for ${byRouteType ? `route type ${routeType}` : serviceId}`;
    return message === null ? [] : [{ path: ["entries", position, "stopTimes"], message }];
  });
}

function toStopTimesMismatch(stopTimes: ScheduleEntry["stopTimes"], sequence: readonly SequenceStop[]): string | null {
  if (stopTimes?.length !== sequence.length) return `${stopTimes?.length ?? "no"} stop times for a sequence of ${sequence.length} stops`;
  const untimed = sequence.findIndex(({ timing }, i) => stopTimes[i] === null && timing !== "estimated");
  return untimed === -1 ? null : `no time at stop ${untimed + 1} of ${sequence.length}, which the sequence schedules`;
}
