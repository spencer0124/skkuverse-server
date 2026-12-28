import { requireCalendarDate } from "../../shared/calendar-date.util";
import type { BusOverrideDoc, BusScheduleDoc } from "./bus-schedule.document";
import { hasPatternEnded, isSelectable, isWeekStartInRange, needsCalendarDay, needsStopTimes, toOverrideDateIssues, pickPattern, toStopTimesIssues, toDay, toNonOperatingDayLabel, toResumeDate, toSuspendedDay, toSuspendWindow } from "./bus-schedule.rules";
import type { DayTimetables, StopSequences } from "./bus-schedule.types";
import type { ScheduleDay, ScheduleNotice } from "./bus-schedule.wire";
import type { ServiceConfigEntry } from "../bus.types";
import type { SchoolRestDay } from "../../calendar/calendar.types";

describe("toNonOperatingDayLabel", () => {
  const dataset = (label: string): SchoolRestDay => ({ label, source: "dataset" });
  const crawled = (label: string): SchoolRestDay => ({ label, source: "crawled" });

  it.each([
    ["the calendar's name passes through", "2026-03-02", "대체공휴일(삼일절)", null, "대체공휴일(삼일절)"],
    ["an election day passes through", "2026-06-03", "전국동시지방선거", null, "전국동시지방선거"],
    ["a SKKU rest day beats a calendar name", "2026-09-28", "임시공휴일", dataset("공자탄신일"), "공자탄신일"],
    ["a SKKU rest day with no calendar name", "2026-09-25", null, dataset("건학기념일"), "건학기념일"],
    ["a crawled rest day yields to a calendar name", "2026-09-25", "추석", crawled("건학기념일"), "추석"],
    ["a crawled rest day with no calendar name", "2026-09-28", null, crawled("공부자탄강일"), "공부자탄강일"],
    ["null on an ordinary day", "2026-03-03", null, null, null],
  ] as Array<[string, string, string | null, SchoolRestDay | null, string | null]>)("%s: %s with %s and %o → %s", (_label, _date, publicHoliday, schoolRestDay, label) => {
    expect(toNonOperatingDayLabel({ publicHoliday, schoolRestDay })).toBe(label);
  });
});

describe("pickPattern", () => {
  const pattern = (patternId: string, effectiveFrom?: string): BusScheduleDoc => ({
    serviceId: "campus-inja",
    patternId,
    days: [1],
    entries: [],
    ...(effectiveFrom ? { effectiveFrom } : {}),
  });

  it("returns the one pattern in effect, with no conflict", () => {
    expect(pickPattern([pattern("weekday")], "2026-10-19", 1)).toEqual({ pattern: pattern("weekday"), conflicting: null });
  });

  it("serves the latest effectiveFrom, then the first patternId, and names the conflict", () => {
    const patterns = [pattern("b"), pattern("a"), pattern("new", "2026-10-19")];

    const picked = pickPattern(patterns, "2026-10-19", 1);

    expect(picked.pattern!.patternId).toBe("new");
    expect(picked.conflicting!.map((p) => p.patternId)).toEqual(["new", "a", "b"]);
  });
});

describe("pickPattern by effectiveUntil", () => {
  const until = (effectiveUntil?: string): BusScheduleDoc => ({
    serviceId: "campus-inja",
    patternId: "pilot",
    days: [1],
    entries: [],
    ...(effectiveUntil ? { effectiveUntil } : {}),
  });

  it.each([
    ["the day before its end", "2026-10-18", true],
    ["its last day", "2026-10-19", true],
    ["the day after its end", "2026-10-20", false],
  ])("serves a pattern ending 2026-10-19 on %s: %s", (_label, date, served) => {
    expect(pickPattern([until("2026-10-19")], date, 1).pattern !== undefined).toBe(served);
  });

  it("serves a pattern with no end on any date", () => {
    expect(pickPattern([until()], "2099-01-01", 1).pattern).toEqual(until());
  });
});

describe("hasPatternEnded", () => {
  const pattern = (effectiveUntil?: string) => ({ ...(effectiveUntil ? { effectiveUntil } : {}) });

  it.each([
    ["the day before its end", "2026-10-18", false],
    ["its last day", "2026-10-19", false],
    ["the day after its end", "2026-10-20", true],
  ])("a pattern ending 2026-10-19 has ended on %s: %s", (_label, date, ended) => {
    expect(hasPatternEnded(pattern("2026-10-19"), date)).toBe(ended);
  });

  it("never ends a pattern with no end date", () => {
    expect(hasPatternEnded(pattern(), "2099-01-01")).toBe(false);
  });
});

describe("toSuspendWindow", () => {
  const today = requireCalendarDate("2026-07-15");

  it.each([
    [null, null],
    [{ from: "2026-06-21" }, null],
    [{ from: "2026-06-21", until: "2026-08-31" }, { invalid: false, resumeDate: "2026-09-01" }],
    [{ from: "2026-07-16", until: "2026-08-31" }, { invalid: false, resumeDate: null }],
    [{ from: "2026-08-31", until: "2026-06-21" }, { invalid: true }],
    [{ from: "bad-date", until: "2026-08-31" }, { invalid: true }],
  ])("%j → %j", (suspend, expected) => {
    expect(toSuspendWindow(suspend, today)).toEqual(expected);
  });
});

describe("toResumeDate", () => {
  const SUSPEND = { from: "2026-06-21", until: "2026-08-31" };

  it.each([
    ["the day before from", SUSPEND, "2026-06-20", null],
    ["from itself", SUSPEND, "2026-06-21", "2026-09-01"],
    ["until itself", SUSPEND, "2026-08-31", "2026-09-01"],
    ["the day after until", SUSPEND, "2026-09-01", null],
    ["no suspension", null, "2026-07-15", null],
    ["a suspension that ends before it starts", { from: "2026-08-31", until: "2026-06-21" }, "2026-07-15", null],
  ])("%s", (_name, suspend, date, expected) => {
    expect(toResumeDate(suspend, requireCalendarDate(date))).toBe(expected);
  });
});

describe("needsCalendarDay", () => {
  const OVERRIDE: BusOverrideDoc = { serviceId: "campus-inja", date: "2026-12-21", type: "noService", notices: [] };
  const KEEPS_HOLIDAYS: ServiceConfigEntry = { operation: "fixed-term", respectsKoreanHolidays: true };
  const IGNORES_HOLIDAYS: ServiceConfigEntry = { operation: "fixed-term" };
  const STORED: DayTimetables = { status: "unpublished", patterns: [] };
  const PUBLISHED: DayTimetables = { status: "published", dayOn: () => ({ kind: "hidden" }) };

  it.each<[string, BusOverrideDoc | undefined, ServiceConfigEntry, DayTimetables, boolean]>([
    ["a service that keeps holidays needs it", undefined, KEEPS_HOLIDAYS, STORED, true],
    ["a published term needs it", undefined, IGNORES_HOLIDAYS, PUBLISHED, true],
    ["a stored pattern of a service that ignores holidays does not", undefined, IGNORES_HOLIDAYS, STORED, false],
    ["an override does not", OVERRIDE, KEEPS_HOLIDAYS, PUBLISHED, false],
  ])("%s", (_name, override, serviceConfig, timetables, expected) => {
    expect(needsCalendarDay({ override, serviceConfig, timetables, serviceNotices: [] })).toBe(expected);
  });
});

describe("toSuspendedDay", () => {
  const SUSPEND = { from: "2026-12-15", until: "2026-12-16" };
  const scheduled = (date: string, dayOfWeek: number): ScheduleDay => ({
    date,
    dayOfWeek,
    display: "schedule",
    label: "기말고사",
    notices: [{ style: "info", text: "서비스 공지", source: "service" }],
    schedule: [{ index: 1, time: "08:00", routeType: "regular", busCount: 1, notes: null }],
  });
  const noService = (date: string, dayOfWeek: number): ScheduleDay => ({ date, dayOfWeek, display: "noService", label: null, notices: [], schedule: [] });

  it.each([
    ["the day before from keeps its timetable", "2026-12-14", 1, SUSPEND, scheduled("2026-12-14", 1)],
    ["from itself is no service", "2026-12-15", 2, SUSPEND, noService("2026-12-15", 2)],
    ["until itself is no service", "2026-12-16", 3, SUSPEND, noService("2026-12-16", 3)],
    ["the day after until keeps its timetable", "2026-12-17", 4, SUSPEND, scheduled("2026-12-17", 4)],
    ["no suspension keeps its timetable", "2026-12-15", 2, null, scheduled("2026-12-15", 2)],
    ["an invalid suspension keeps its timetable", "2026-12-15", 2, { from: "2026-12-16", until: "2026-12-15" }, scheduled("2026-12-15", 2)],
  ])("%s", (_case, date, dayOfWeek, suspend, expected) => {
    expect(toSuspendedDay(scheduled(date, dayOfWeek), suspend)).toEqual(expected);
  });

  it("returns a copy, leaving the day it was given as it was", () => {
    const day = scheduled("2026-12-15", 2);

    toSuspendedDay(day, SUSPEND);

    expect(day).toEqual(scheduled("2026-12-15", 2));
  });
});

describe("isWeekStartInRange", () => {
  const NOW = new Date("2026-03-09T16:30:00Z");

  it.each([
    ["2025-03-09", false],
    ["2025-03-10", true],
    ["2026-03-10", true],
    ["2027-03-10", true],
    ["2027-03-11", false],
    ["2026-02-31", false],
    ["9999-12-27", false],
  ])("%s → %s", (from, expected) => {
    expect(isWeekStartInRange(from, NOW)).toBe(expected);
  });
});

describe("isWeekStartInRange on 29 February", () => {
  it.each([
    ["2027-02-27", false],
    ["2027-02-28", true],
    ["2029-02-28", true],
    ["2029-03-01", false],
  ])("counts a year either way as ending on 28 February: %s → %s", (from, expected) => {
    expect(isWeekStartInRange(from, new Date("2028-02-28T16:30:00Z"))).toBe(expected);
  });
});

type OverrideEntries = NonNullable<BusOverrideDoc["entries"]>;

describe("toDay", () => {
  const override = (entries: OverrideEntries): BusOverrideDoc => ({ serviceId: "campus-inja", date: "2026-12-21", type: "replace", label: "방학", notices: [], entries });
  const dayOf = (entries: OverrideEntries) =>
    toDay(requireCalendarDate("2026-12-21"), { override: override(entries), restDayLabel: null, timetable: undefined, serviceNotices: [] });

  it("numbers an override's entries stored without an index by their position", () => {
    const day = dayOf([
      { time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] },
      { time: "13:30", routeType: "regular", busCount: 1, notes: null, stopTimes: ["13:30", null] },
    ]);

    expect(day.schedule).toEqual([
      { index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] },
      { index: 2, time: "13:30", routeType: "regular", busCount: 1, notes: null, stopTimes: ["13:30", null] },
    ]);
  });

  it.each([
    ["first", { index: 7, time: "10:00", routeType: "regular", busCount: 1, notes: null }],
    ["after the time", { time: "10:00", index: 7, routeType: "regular", busCount: 1, notes: null }],
  ])("keeps an override entry's stored index, stored %s, and its keys in stored order", (_where, entry) => {
    const day = dayOf([entry]);

    expect(JSON.stringify(day.schedule)).toBe(JSON.stringify([entry]));
  });
});

describe("toDay by timetable state", () => {
  const MONDAY = requireCalendarDate("2026-12-21");
  const SERVICE_NOTICE: ScheduleNotice = { style: "info", text: "무료 · 킹고M QR 탑승", source: "service" };
  const STATE_NOTICE: ScheduleNotice = { style: "info", text: "상태 안내", source: "service" };
  const RUN = { index: 1, time: "07:45", routeType: "regular", busCount: 1, notes: null, stopTimes: ["07:45", null] };
  const EMPTY = { override: undefined, restDayLabel: null, timetable: undefined, serviceNotices: [SERVICE_NOTICE] };

  it.each([
    ["schedule", [SERVICE_NOTICE, STATE_NOTICE], [RUN]],
    ["upcoming", [SERVICE_NOTICE, STATE_NOTICE], [RUN]],
    ["notPosted", [STATE_NOTICE], []],
    ["ended", [STATE_NOTICE], []],
  ] as const)("takes the display of a %s timetable, and the service's notices only when it has runs to show", (display, notices, schedule) => {
    const day = toDay(MONDAY, { ...EMPTY, timetable: { display, entries: [...schedule], notices: [STATE_NOTICE] } });

    expect(day).toEqual({ date: "2026-12-21", dayOfWeek: 1, display, label: null, notices, schedule });
  });

  it("is hidden, with no label, notice or run, when no timetable gives the date a day", () => {
    const day = toDay(MONDAY, EMPTY);

    expect(day).toEqual({ date: "2026-12-21", dayOfWeek: 1, display: "hidden", label: null, notices: [], schedule: [] });
  });

  it("leaves a rest day as no service with its label, whatever the timetable says", () => {
    const day = toDay(MONDAY, { ...EMPTY, restDayLabel: "성탄절", timetable: { display: "notPosted", entries: [], notices: [STATE_NOTICE] } });

    expect(day).toEqual({ date: "2026-12-21", dayOfWeek: 1, display: "noService", label: "성탄절", notices: [], schedule: [] });
  });
});

describe("isSelectable", () => {
  const day = (display: string, notices: ScheduleNotice[] = []): ScheduleDay => ({ date: "2026-12-21", dayOfWeek: 1, display, label: null, notices, schedule: [] });
  const NOTICE: ScheduleNotice = { style: "info", text: "안내", source: "override" };

  it.each([
    ["schedule", day("schedule"), true],
    ["upcoming", day("upcoming"), true],
    ["notPosted", day("notPosted"), true],
    ["ended", day("ended"), true],
    ["noService with a notice", day("noService", [NOTICE]), true],
    ["noService with none", day("noService"), false],
    ["hidden", day("hidden"), false],
    ["a display the server never sends", day("unknown"), false],
  ])("%s → %s", (_name, scheduleDay, expected) => {
    expect(isSelectable(scheduleDay)).toBe(expected);
  });
});

describe("toOverrideDateIssues", () => {
  const NOW = new Date("2026-12-23T16:30:00Z");
  const SUSPEND = { from: "2026-12-28", until: "2026-12-30" };

  it.each([
    ["yesterday in KST, still today in UTC", "2026-12-23", null, [/before today 2026-12-24/]],
    ["today in KST", "2026-12-24", null, []],
    ["tomorrow", "2026-12-25", null, []],
    ["a day no calendar holds", "2026-02-30", null, [/not a calendar date/]],
    ["a date without padding", "2027-1-4", null, [/not a calendar date/]],
    ["the day before a suspension", "2026-12-27", SUSPEND, []],
    ["the first day of a suspension", "2026-12-28", SUSPEND, [/suspended.*2026-12-31/]],
    ["the last day of a suspension", "2026-12-30", SUSPEND, [/suspended.*2026-12-31/]],
    ["the day a service resumes", "2026-12-31", SUSPEND, []],
    ["a past day of a suspension", "2026-12-23", { from: "2026-12-20", until: "2026-12-30" }, [/before today/, /suspended/]],
  ])("%s", (_name, date, suspend, messages) => {
    const issues = toOverrideDateIssues(date, { now: NOW, suspend });

    expect(issues).toEqual(messages.map((message) => ({ path: ["date"], message: expect.stringMatching(message) })));
  });
});

const SEQUENCES: StopSequences = {
  "campus-jain": {
    regular: [
      { action: "board", timing: "scheduled" },
      { action: "alight", timing: "estimated" },
      { action: "alight", timing: "scheduled" },
    ],
  },
};

describe("needsStopTimes", () => {
  it.each([
    ["campus-jain", true],
    ["fasttrack-inja", false],
    ["constructor", false],
  ])("%s → %s", (serviceId, expected) => {
    expect(needsStopTimes(serviceId, SEQUENCES)).toBe(expected);
  });
});

describe("toStopTimesIssues", () => {
  const entry = (stopTimes?: Array<string | null>, routeType = "regular") => ({ time: "10:30", routeType, busCount: 1, notes: null, ...(stopTimes && { stopTimes }) });

  it.each([
    ["one time for each stop", "campus-jain", entry(["10:30", "10:50", "11:30"]), null],
    ["no time at an estimated stop", "campus-jain", entry(["10:30", null, "11:30"]), null],
    ["no time at a scheduled stop", "campus-jain", entry(["10:30", null, null]), /no time at stop 3/],
    ["a time too few", "campus-jain", entry(["10:30", null]), /2 stop times.*3 stops/],
    ["a time too many", "campus-jain", entry(["10:30", null, "11:30", "11:40"]), /4 stop times.*3 stops/],
    ["no stop times where the service has a sequence", "campus-jain", entry(), /no stop times.*3 stops/],
    ["a route type with no sequence", "campus-jain", entry(["10:30", null, "11:30"], "hakbu"), /no stop sequence for route type hakbu/],
    ["a route type named as an object's own member", "campus-jain", entry(["10:30", null, "11:30"], "constructor"), /no stop sequence for route type constructor/],
    ["no stop times where the service has no sequence", "fasttrack-inja", entry(), null],
    ["stop times where the service has no sequence", "fasttrack-inja", entry(["10:30", "11:30"]), /no stop sequence for fasttrack-inja/],
  ])("%s", (_name, serviceId, run, message) => {
    const issues = toStopTimesIssues({ serviceId, entries: [run] }, SEQUENCES);

    expect(issues).toEqual(message === null ? [] : [{ path: ["entries", 0, "stopTimes"], message: expect.stringMatching(message) }]);
  });

  it("points at each bad run by its position", () => {
    const issues = toStopTimesIssues({ serviceId: "campus-jain", entries: [entry(), entry(["10:30", null, "11:30"]), entry()] }, SEQUENCES);

    expect(issues.map(({ path }) => path)).toEqual([["entries", 0, "stopTimes"], ["entries", 2, "stopTimes"]]);
  });

  it("asks nothing of a closed day", () => {
    expect(toStopTimesIssues({ serviceId: "campus-jain", entries: undefined }, SEQUENCES)).toEqual([]);
  });
});

describe("toOverrideDateIssues in a break until the last date a calendar holds", () => {
  it("names the day after it, in the year 10000", () => {
    const issues = toOverrideDateIssues("2026-12-28", { now: new Date("2026-12-23T16:30:00Z"), suspend: { from: "2026-12-28", until: "9999-12-31" } });

    expect(issues).toEqual([{ path: ["date"], message: expect.stringContaining("until it resumes on 10000-01-01") }]);
  });
});
