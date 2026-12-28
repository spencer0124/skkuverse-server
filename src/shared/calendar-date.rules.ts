import moment from "moment-timezone";
import type { CalendarDate } from "./brand.types";
import { CALENDAR_DATE_FORMAT } from "./calendar-date.constants";

export function isCalendarDate(value: string): value is CalendarDate {
  return moment(value, CALENDAR_DATE_FORMAT, true).isValid();
}
