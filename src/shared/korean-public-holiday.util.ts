import Holidays from "date-holidays";
import moment from "moment-timezone";
import { CALENDAR_DATE_FORMAT } from "./calendar-date.constants";
import { withKstOffset } from "./kst-offset.util";
import { KST_TIME_ZONE } from "./time-zone.constants";

// date-holidays computes KR public and substitute holidays for any year, but cannot predict temporary holidays
// or election days.
const krHolidays = new Holidays("KR");

const HOLIDAY_YEARS = { first: 1900, last: 2999 } as const;

export function toHolidayYear(dateStr: string): number {
  const day = moment.tz(dateStr, CALENDAR_DATE_FORMAT, true, KST_TIME_ZONE);
  if (!day.isValid() || day.year() < HOLIDAY_YEARS.first || day.year() > HOLIDAY_YEARS.last) {
    throw new RangeError(`${dateStr} is not a date from ${HOLIDAY_YEARS.first} to ${HOLIDAY_YEARS.last}`);
  }
  return day.year();
}

const answered = new Map<string, string | null>();

export function lookupKoreanPublicHoliday(dateStr: string): string | null {
  toHolidayYear(dateStr);
  if (answered.has(dateStr)) return answered.get(dateStr) ?? null;
  const holidays = krHolidays.isHoliday(new Date(withKstOffset(`${dateStr}T12:00:00`)));
  const name = (holidays && holidays.find((h) => h.type === "public")?.name) || null;
  answered.set(dateStr, name);
  return name;
}
