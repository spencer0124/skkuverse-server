import type { PublishedRun } from "../shuttle-facts/bus-shuttle-facts.document";
import type { CalendarDay } from "../../calendar/calendar.types";
import type { BusOverrideDoc, BusScheduleDoc } from "./bus-schedule.document";
import { toPublishedTimetableDay, toServiceDay, toStoredTimetableDay } from "./bus-schedule.mapper";
import type { DayTimetables, ServiceDaySources } from "./bus-schedule.types";

const run = (time: string, overrides: Partial<PublishedRun> = {}): PublishedRun => ({ time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null], ...overrides });
const entry = (index: number, time: string, overrides: Record<string, unknown> = {}) => ({ index, time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null], ...overrides });
const POSTING_LINK = { actionType: "external", actionValue: "https://www.skku.edu/skku/campus/support/welfare_12.do" };

describe("toStoredTimetableDay", () => {
  it("serves a stored pattern's entries as stored", () => {
    const stored = { index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] };
    const pattern: BusScheduleDoc = { serviceId: "campus-inja", patternId: "weekday", days: [1], entries: [stored] };

    expect(toStoredTimetableDay(pattern)).toEqual({ display: "schedule", entries: [stored], notices: [] });
  });

  it("is no timetable when no pattern applies", () => {
    expect(toStoredTimetableDay(undefined)).toBeUndefined();
  });
});

describe("toPublishedTimetableDay", () => {
  it("numbers a posted day's runs, with no notice", () => {
    const day = toPublishedTimetableDay({ kind: "posted", runs: [run("07:00"), run("10:00", { notes: "양재역 07:45" })] });

    expect(day).toEqual({ display: "schedule", entries: [entry(1, "07:00"), entry(2, "10:00", { notes: "양재역 07:45" })], notices: [] });
  });

  it.each([
    ["2027년 1학기", { year: 2027, kind: "semester1" as const }],
    ["2027년 하계방학", { year: 2027, kind: "summer" as const }],
    ["2027년 2학기", { year: 2027, kind: "semester2" as const }],
    ["2026년 동계방학", { year: 2026, kind: "winter" as const }],
  ])("gives a term with no record a notPosted day naming %s, with the posting page to open", (termName, term) => {
    const day = toPublishedTimetableDay({ kind: "notPosted", term });

    expect(day).toEqual({
      display: "notPosted",
      entries: [],
      notices: [{ style: "info", text: `학교에서 아직 ${termName} 시간표를 공지하지 않았어요`, source: "service", link: POSTING_LINK }],
    });
  });

  it.each([
    ["a Monday", "2026-10-19", "10/19(월)부터 운행"],
    ["a Tuesday in a later year, in a single-digit month", "2027-03-02", "3/2(화)부터 운행"],
    ["a Sunday", "2026-12-27", "12/27(일)부터 운행"],
  ])("gives a service not yet started an upcoming day with its runs and the date it starts: %s", (_name, start, text) => {
    const day = toPublishedTimetableDay({ kind: "upcoming", start, runs: [run("07:45"), run("09:20")] });

    expect(day).toEqual({ display: "upcoming", entries: [entry(1, "07:45"), entry(2, "09:20")], notices: [{ style: "info", text, source: "service" }] });
  });

  it("gives an ended service an ended day with no run and one notice", () => {
    const day = toPublishedTimetableDay({ kind: "ended" });

    expect(day).toEqual({ display: "ended", entries: [], notices: [{ style: "info", text: "운행이 종료되었습니다", source: "service" }] });
  });

  it.each([
    ["a posted term's weekday with no run", { kind: "hidden" as const }],
    ["a posted day that lists no run", { kind: "posted" as const, runs: [] }],
  ])("is no timetable on %s", (_name, day) => {
    expect(toPublishedTimetableDay(day)).toBeUndefined();
  });
});

describe("toServiceDay", () => {
  const MONDAY = "2026-12-21";
  const WINTER = { year: 2026, kind: "winter" as const };
  const calendarDay = (publicHoliday: string | null = null): CalendarDay => ({
    date: MONDAY,
    publicHoliday,
    schoolRestDay: null,
    academicPeriod: { kind: "vacation", term: null, source: "crawled" },
    academicPeriodName: WINTER,
  });
  const pattern = (patternId: string, time: string, extra: Partial<BusScheduleDoc> = {}): BusScheduleDoc => ({
    serviceId: "campus-inja",
    patternId,
    days: [1],
    entries: [entry(1, time)],
    ...extra,
  });
  const stored = (...patterns: BusScheduleDoc[]): DayTimetables => ({ status: "unpublished", patterns });
  const sources = (extra: Partial<ServiceDaySources> = {}): ServiceDaySources => ({
    serviceConfig: { operation: "continuous", usualWeekdays: [1, 2, 3, 4, 5], respectsKoreanHolidays: true },
    override: undefined,
    calendarDay: calendarDay(),
    timetables: stored(pattern("weekday", "10:00")),
    serviceNotices: [{ style: "info", text: "서비스 공지" }],
    ...extra,
  });
  const SERVICE_NOTICE = { style: "info", text: "서비스 공지", source: "service" };
  const head = { date: MONDAY, dayOfWeek: 1 };
  const EXTRA_RUNS: BusOverrideDoc = { serviceId: "campus-inja", date: MONDAY, type: "replace", label: null, notices: [{ style: "info", text: "증편" }], entries: [{ time: "13:30" }] };

  it("runs the stored pattern in effect that weekday, under the service's notices", () => {
    const { day, conflicting } = toServiceDay(MONDAY, sources());

    expect(day).toEqual({ ...head, display: "schedule", label: null, notices: [SERVICE_NOTICE], schedule: [entry(1, "10:00")] });
    expect(conflicting).toBeNull();
  });

  it("runs a published term's day, asked by date, weekday and academic period, instead of a stored pattern", () => {
    const asked: unknown[] = [];
    const timetables: DayTimetables = {
      status: "published",
      dayOn: (on) => {
        asked.push(on);
        return { kind: "posted", runs: [run("13:30")] };
      },
    };

    const { day } = toServiceDay(MONDAY, sources({ timetables }));

    expect(day).toEqual({ ...head, display: "schedule", label: null, notices: [SERVICE_NOTICE], schedule: [entry(1, "13:30")] });
    expect(asked).toEqual([{ date: MONDAY, weekday: 1, academicPeriodName: WINTER }]);
  });

  it("closes a holiday with its name, and runs it for a service that ignores holidays", () => {
    const holiday = calendarDay("성탄절");

    const closed = toServiceDay(MONDAY, sources({ calendarDay: holiday }));
    const open = toServiceDay(MONDAY, sources({ calendarDay: holiday, serviceConfig: { operation: "fixed-term" } }));

    expect(closed.day).toEqual({ ...head, display: "noService", label: "성탄절", notices: [], schedule: [] });
    expect(open.day.display).toBe("schedule");
  });

  it("lets an override win over a holiday and the timetable", () => {
    const { day } = toServiceDay(MONDAY, sources({ override: EXTRA_RUNS, calendarDay: calendarDay("성탄절") }));

    expect(day).toEqual({
      ...head,
      display: "schedule",
      label: null,
      notices: [SERVICE_NOTICE, { style: "info", text: "증편", source: "override" }],
      schedule: [{ index: 1, time: "13:30" }],
    });
  });

  it("names every pattern that applies to the date when several do, the served one first", () => {
    const later = pattern("later", "11:00", { effectiveFrom: "2026-12-01" });

    const { day, conflicting } = toServiceDay(MONDAY, sources({ timetables: stored(pattern("weekday", "10:00"), later) }));

    expect(day.schedule).toEqual([entry(1, "11:00")]);
    expect(conflicting?.map((each) => each.patternId)).toEqual(["later", "weekday"]);
  });

  it("is hidden on a day no pattern runs", () => {
    const { day } = toServiceDay("2026-12-22", sources());

    expect(day).toEqual({ date: "2026-12-22", dayOfWeek: 2, display: "hidden", label: null, notices: [], schedule: [] });
  });

  it.each<[string, Partial<ServiceDaySources>]>([
    ["a service that keeps holidays", {}],
    ["a published term", { serviceConfig: { operation: "fixed-term" }, timetables: { status: "published", dayOn: () => ({ kind: "ended" }) } }],
  ])("refuses to answer %s without the calendar day", (_name, extra) => {
    expect(() => toServiceDay(MONDAY, sources({ ...extra, calendarDay: null }))).toThrow(/calendar day/);
  });

  it("needs no calendar day for an override", () => {
    expect(toServiceDay(MONDAY, sources({ override: EXTRA_RUNS, calendarDay: null })).day.display).toBe("schedule");
  });
});
