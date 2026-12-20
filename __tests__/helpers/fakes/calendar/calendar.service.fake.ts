import { lookupRestDay, toRestDays } from "../../../../src/calendar/calendar.rules";
import type { CalendarService } from "../../../../src/calendar/calendar.service";
import type { AcademicPeriod, AcademicPeriodName, CalendarDay, CalendarSnapshot } from "../../../../src/calendar/calendar.types";
import type { PublicOf } from "../public-of";

export class FakeCalendarService implements PublicOf<CalendarService> {
  names = new Map<string, string>();
  restDayLabels: Record<string, string> = {};
  revision = "1";
  academicPeriod: AcademicPeriod = { kind: "vacation", term: null, source: "rule" };
  academicPeriodName: AcademicPeriodName = { year: 2026, kind: "winter" };

  async publicHolidayName(dateStr: string): Promise<string | null> {
    return this.names.get(dateStr) ?? null;
  }

  async current(): Promise<CalendarSnapshot> {
    return { revisionKey: this.revision, dayOf: async (dateStr) => this.dayOf(dateStr) };
  }

  private dayOf(dateStr: string): CalendarDay {
    const label = lookupRestDay(toRestDays(this.restDayLabels), dateStr);
    const schoolRestDay = label === null ? null : { label, source: "dataset" as const };
    return { date: dateStr, publicHoliday: this.names.get(dateStr) ?? null, schoolRestDay, academicPeriod: this.academicPeriod, academicPeriodName: this.academicPeriodName };
  }
}
