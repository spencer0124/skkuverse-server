import moment from "moment-timezone";
import "moment/locale/ko";
import type { CalendarDate } from "./brand.types";
import { CALENDAR_DATE_FORMAT } from "./calendar-date.constants";
import { requireCalendarDate } from "./calendar-date.util";
import { KST_TIME_ZONE } from "./time-zone.constants";

const SATURDAY_ISO_WEEKDAY = 6;
const STAMP_LOCALE = "ko";
const WALL_CLOCK_FORMAT = `${CALENDAR_DATE_FORMAT} HH:mm`;

export function toKstDate(instant: Date): CalendarDate {
  return requireCalendarDate(moment(instant).tz(KST_TIME_ZONE).format(CALENDAR_DATE_FORMAT));
}

export function toKstInstant(ms: number): string {
  return moment(ms).tz(KST_TIME_ZONE).format(`${CALENDAR_DATE_FORMAT}THH:mm:ssZ`);
}

export function toKstTimeOfDay(instant: Date): string {
  return moment(instant).tz(KST_TIME_ZONE).format("HH:mm");
}

export function isKstWeekend(instant: Date): boolean {
  return moment(instant).tz(KST_TIME_ZONE).isoWeekday() >= SATURDAY_ISO_WEEKDAY;
}

export function withKstOffset(localDateTime: string): string {
  return `${localDateTime}+09:00`;
}

// Reads the time as moment's lenient HH:mm does: "9:05" is 09:05 and "24:00" the next midnight.
export function toKstDateTime(date: string, time: string): Date {
  return moment.tz(`${date} ${time}`, WALL_CLOCK_FORMAT, KST_TIME_ZONE).toDate();
}

export function toKstDayStart(instant: Date): Date {
  return moment(instant).tz(KST_TIME_ZONE).startOf("day").toDate();
}

export function toKstDayBounds(date: string): { startsAt: Date; endsAt: Date } {
  const startsAt = toKstDateTime(date, "00:00");
  return { startsAt, endsAt: moment(startsAt).tz(KST_TIME_ZONE).add(1, "day").toDate() };
}

export function parseKstStamp(text: string, format: string): Date | null {
  const stamp = moment.tz(text, format, STAMP_LOCALE, true, KST_TIME_ZONE);
  return stamp.isValid() ? stamp.toDate() : null;
}

// moment's non-strict read, for upstream text parseKstStamp would refuse: unpadded or trailing text, a
// missing time. An Invalid Date where even that finds no date.
export function parseKstStampLeniently(text: string, format: string): Date {
  return moment.tz(text, format, STAMP_LOCALE, KST_TIME_ZONE).toDate();
}

export function formatKstStamp(instant: Date, format: string): string {
  return moment(instant).tz(KST_TIME_ZONE).locale(STAMP_LOCALE).format(format);
}
