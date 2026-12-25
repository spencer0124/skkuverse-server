import type { PublicHoliday, RestDays, Semester } from "./calendar.types";

export interface PublicHolidaysDoc {
  _id: number;
  holidays: PublicHoliday[];
  fetchedAt: Date;
}

export interface SkkuRestDaysDatasetDoc {
  _id: string;
  revision: number;
  data: Record<string, string>;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredRestDays = Pick<SkkuRestDaysDatasetDoc, "revision"> & { data: RestDays };

export interface AcademicCalendarDoc {
  _id: string;
  year: number;
  contentHash: string;
  semesters: Semester[];
  restDays: Array<{ date: string; title: string }>;
}

export interface StoredCalendar {
  restDays: RestDays;
  academicYears: readonly AcademicCalendarDoc[];
  publicHolidayYears: readonly PublicHolidaysDoc[];
}
