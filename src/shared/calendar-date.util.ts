import moment from "moment-timezone";
import type { CalendarDate } from "./brand.types";
import { CALENDAR_DATE_FORMAT } from "./calendar-date.constants";
import { isCalendarDate } from "./calendar-date.rules";

export function parseCalendarDate(text: string): CalendarDate | null {
  return isCalendarDate(text) ? text : null;
}

export function requireCalendarDate(text: string): CalendarDate {
  if (!isCalendarDate(text)) throw new RangeError(`${text} is not a calendar date`);
  return text;
}

const MS_PER_DAY = 86_400_000;

export function toDayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY;
}

export function toCalendarDate(dayNumber: number): string {
  return new Date(dayNumber * MS_PER_DAY).toISOString().slice(0, 10);
}

export const toWeekdayIndex = (dayNumber: number): number => (((dayNumber + 3) % 7) + 7) % 7;

export const toIsoWeekday = (date: CalendarDate): number => toWeekdayIndex(toDayNumber(date)) + 1;

export const addCalendarDays = (date: CalendarDate, days: number): CalendarDate => requireCalendarDate(toCalendarDate(toDayNumber(date) + days));

// 29 February moves to 28 February in a year without one.
export function addCalendarYears(date: CalendarDate, years: number): CalendarDate {
  return requireCalendarDate(moment.utc(date, CALENDAR_DATE_FORMAT, true).add(years, "years").format(CALENDAR_DATE_FORMAT));
}

export const toMonday = (date: CalendarDate): CalendarDate => addCalendarDays(date, 1 - toIsoWeekday(date));

export function countWeekdays(firstDay: number, lastDay: number, weekdays: ReadonlySet<number>): number {
  const toDaysUntil = (weekday: number): number => (weekday - toWeekdayIndex(firstDay) + 7) % 7;
  return [...weekdays].reduce((count, weekday) => count + Math.max(0, Math.floor((lastDay - firstDay - toDaysUntil(weekday)) / 7) + 1), 0);
}

export const toLastWeekday = (lastDay: number, weekdays: ReadonlySet<number>): number => lastDay - Math.min(...[...weekdays].map((weekday) => (toWeekdayIndex(lastDay) - weekday + 7) % 7));
