import { CalendarReadError } from "../../../../src/calendar/calendar.error";
import type { AcademicCalendarDoc, PublicHolidaysDoc } from "../../../../src/calendar/calendar.document";
import type { CalendarRepository } from "../../../../src/calendar/calendar.repository";
import { academicCalendarDoc, publicHolidaysDoc, storedRestDays } from "../../../../src/calendar/calendar.schema";
import type { PublicHoliday, RestDaysRevision } from "../../../../src/calendar/calendar.types";
import type { PublicOf } from "../public-of";

const SKKU_REST_DAYS = "skku-rest-days";

export class FakeCalendarRepository implements PublicOf<CalendarRepository> {
  years = new Map<number, PublicHolidaysDoc>();
  reads = 0;
  failWith: Error | null = null;
  restDaysDataset: { revision: unknown; data: unknown } | null = null;
  failRestDaysWith: Error | null = null;
  restDaysReadCount = 0;
  academicCalendars = new Map<string, Record<string, unknown>>();
  failAcademicWith: Error | null = null;
  academicReadCount = 0;

  store(year: number, holidays: PublicHoliday[], fetchedAt = new Date("2026-10-16T00:00:00Z")): this {
    this.years.set(year, { _id: year, holidays, fetchedAt });
    return this;
  }

  async listPublicHolidayYears(): Promise<readonly PublicHolidaysDoc[]> {
    this.reads += 1;
    if (this.failWith) throw this.failWith;
    return [...this.years.values()].flatMap((doc) => {
      const parsed = publicHolidaysDoc.safeParse({ ...doc, holidays: doc.holidays.map((holiday) => ({ ...holiday })) });
      return parsed.success ? [parsed.data] : [];
    });
  }

  storeRestDays(data: unknown): number {
    const current = this.restDaysDataset?.revision;
    const revision = typeof current === "number" ? current + 1 : 1;
    this.restDaysDataset = { revision, data: structuredClone(data) };
    return revision;
  }

  async findRestDays(): Promise<RestDaysRevision | null> {
    if (this.failRestDaysWith) throw new CalendarReadError(SKKU_REST_DAYS, this.failRestDaysWith);
    this.restDaysReadCount += 1;
    if (this.restDaysDataset === null) return null;
    const parsed = storedRestDays.safeParse(structuredClone(this.restDaysDataset));
    return parsed.success ? { revision: parsed.data.revision, restDays: parsed.data.data } : null;
  }

  storeAcademicYear(doc: Record<string, unknown>): this {
    this.academicCalendars.set(String(doc._id), structuredClone(doc));
    return this;
  }

  async listAcademicYears(): Promise<readonly AcademicCalendarDoc[]> {
    this.academicReadCount += 1;
    if (this.failAcademicWith) throw this.failAcademicWith;
    return [...this.academicCalendars.values()].flatMap((doc) => {
      const { _id, year, contentHash, semesters, restDays } = structuredClone(doc);
      const parsed = academicCalendarDoc.safeParse({ _id, year, contentHash, semesters, restDays });
      return parsed.success ? [parsed.data] : [];
    });
  }
}
