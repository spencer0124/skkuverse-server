import type { StoredCalendar } from "./calendar.document";
import { lookupPublicHoliday, toCalendarDay, toSchoolRestDayLabel } from "./calendar.mapper";
import { toRestDays } from "./calendar.rules";

describe("toSchoolRestDayLabel", () => {
  it.each([
    ["공부자탄강일(수업일수 1/4)", "공부자탄강일"],
    ["공부자탄강일 (수업일수 1/4)", "공부자탄강일"],
    ["건학기념일 · 공부자탄강일(수업일수 1/4)", "건학기념일 · 공부자탄강일"],
    ["공부자탄강일(수업일수 1/4) · 건학기념일", "공부자탄강일 · 건학기념일"],
    ["건학기념일", "건학기념일"],
    ["개교기념일(대학원)", "개교기념일(대학원)"],
  ])("%s is shown as %s", (title, label) => {
    expect(toSchoolRestDayLabel(title)).toBe(label);
  });
});

const FETCHED_AT = new Date("2026-10-16T16:30:00Z");
const HOLIDAYS_2026 = { _id: 2026, holidays: [{ date: "2026-06-03", name: "전국동시지방선거" }], fetchedAt: FETCHED_AT };
const CRAWLED_2026 = {
  _id: "2026",
  year: 2026,
  contentHash: "sha256:2026",
  semesters: [
    { term: 1 as const, start: "2026-03-03", end: "2026-06-22" },
    { term: 2 as const, start: "2026-08-31", end: "2026-12-18" },
  ],
  restDays: [
    { date: "2026-09-25", title: "건학기념일(수업일수 1/4)" },
    { date: "2026-09-28", title: "공부자탄강일" },
  ],
};
const calendar = (stored: Partial<StoredCalendar> = {}): StoredCalendar => ({ restDays: toRestDays({ "09-28": "공자탄신일" }), academicYears: [], publicHolidayYears: [], ...stored });

describe("lookupPublicHoliday", () => {
  it.each([
    ["a day the stored year lists", "2026-06-03", { name: "전국동시지방선거", ruledYear: null }],
    ["a day the stored year leaves out, even one the rules call a holiday", "2026-10-09", { name: null, ruledYear: null }],
    ["a holiday of a year not stored, from the rules", "2029-05-07", { name: "어린이날 (대체공휴일)", ruledYear: 2029 }],
    ["an ordinary day of a year not stored, from the rules", "2029-05-08", { name: null, ruledYear: 2029 }],
  ])("answers %s", (_name, date, expected) => {
    expect(lookupPublicHoliday(date, [HOLIDAYS_2026])).toEqual(expected);
  });

  it("throws on a day that does not exist, in a stored year too", () => {
    expect(() => lookupPublicHoliday("2026-02-29", [HOLIDAYS_2026])).toThrow(RangeError);
  });
});

describe("toCalendarDay", () => {
  it("answers a day from the stored years alone, with nothing left to the rules", () => {
    const resolved = toCalendarDay("2026-06-03", calendar({ academicYears: [CRAWLED_2026], publicHolidayYears: [HOLIDAYS_2026] }));

    expect(resolved).toEqual({
      day: {
        date: "2026-06-03",
        publicHoliday: "전국동시지방선거",
        schoolRestDay: null,
        academicPeriod: { kind: "semester", term: 1, source: "crawled" },
        academicPeriodName: { year: 2026, kind: "semester1" },
      },
      ruledYears: [],
    });
  });

  it.each([
    ["the dataset's rest day before the crawled one", "2026-09-28", { label: "공자탄신일", source: "dataset" }],
    ["the crawled rest day, without its class-day count", "2026-09-25", { label: "건학기념일", source: "crawled" }],
    ["no rest day", "2026-09-29", null],
  ])("answers %s", (_name, date, schoolRestDay) => {
    const { day } = toCalendarDay(date, calendar({ academicYears: [CRAWLED_2026], publicHolidayYears: [HOLIDAYS_2026] }));

    expect(day.schoolRestDay).toEqual(schoolRestDay);
  });

  it("takes the semesters of the academic year the date falls in, not of its calendar year", () => {
    const { day } = toCalendarDay("2027-02-26", calendar({ academicYears: [CRAWLED_2026] }));

    expect(day).toMatchObject({ academicPeriod: { kind: "vacation", source: "crawled" }, academicPeriodName: { year: 2026, kind: "winter" } });
  });

  it("names each year answered from the rules, once per lookup and in the order they were asked", () => {
    const resolved = toCalendarDay("2025-03-04", calendar());

    expect(resolved.day).toMatchObject({ publicHoliday: null, academicPeriod: { kind: "semester", term: 1, source: "rule" } });
    expect(resolved.ruledYears).toEqual([
      { ruled: "publicHolidays", year: 2025 },
      { ruled: "semesters", year: 2025 },
      { ruled: "publicHolidays", year: 2025 },
      { ruled: "publicHolidays", year: 2025 },
    ]);
  });
});
