/**
 * The runs a day's timetable serves, as schedule entries (ADR 0015, D9). A stored pattern's entries are served as
 * stored, each posted. A published day's runs are numbered from 1 and keep their published basis; a day carried from
 * the previous period of its class marks each run previous, names that period in its notes ahead of any note of its
 * own, and adds the notice that the school has not posted this period's timetable; a day with no runs is no
 * timetable, so the day takes the service's fallback display.
 */
import type { PublishedRun } from "../shuttle-facts/bus-shuttle-facts.document";
import type { BusScheduleDoc } from "./bus-schedule.document";
import { toPublishedTimetableDay, toStoredTimetableDay } from "./bus-schedule.mapper";

const run = (time: string, overrides: Partial<PublishedRun> = {}): PublishedRun => ({ time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null], basis: "posted", ...overrides });
const entry = (index: number, time: string, overrides: Record<string, unknown> = {}) => ({ index, time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null], basis: "posted", ...overrides });
const VACATION_NOTICE = { style: "info", text: "학교에서 아직 이번 방학 시간표를 공지하지 않았어요", source: "service" };
const SEMESTER_NOTICE = { style: "info", text: "학교에서 아직 이번 학기 시간표를 공지하지 않았어요", source: "service" };

describe("toStoredTimetableDay", () => {
  it("serves a stored pattern's entries as stored, each posted", () => {
    // Arrange
    const stored = { index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] };
    const pattern: BusScheduleDoc = { serviceId: "campus-inja", patternId: "weekday", days: [1], entries: [stored] };

    // Act & Assert
    expect(toStoredTimetableDay(pattern)).toEqual({ entries: [{ ...stored, basis: "posted" }], notices: [] });
  });

  it("is no timetable when no pattern applies", () => {
    // Act & Assert
    expect(toStoredTimetableDay(undefined)).toBeUndefined();
  });
});

describe("toPublishedTimetableDay", () => {
  it("numbers a posted day's runs and keeps their basis, with no notice", () => {
    // Act
    const day = toPublishedTimetableDay({ kind: "posted", runs: [run("07:00"), run("10:00", { notes: "양재역 07:45" })], periodClass: "semester" });

    // Assert
    expect(day).toEqual({ entries: [entry(1, "07:00"), entry(2, "10:00", { notes: "양재역 07:45" })], notices: [] });
  });

  it.each([
    ["vacation", "지난 방학 시간표", VACATION_NOTICE],
    ["semester", "지난 학기 시간표", SEMESTER_NOTICE],
  ] as const)("marks a day carried from the previous %s, names it in each run's notes and adds the notice", (periodClass, sourceText, notice) => {
    // Act
    const day = toPublishedTimetableDay({ kind: "previous", runs: [run("10:00"), run("13:30", { notes: "자과캠 출발" })], periodClass });

    // Assert
    expect(day).toEqual({
      entries: [entry(1, "10:00", { notes: sourceText, basis: "previous" }), entry(2, "13:30", { notes: `${sourceText} · 자과캠 출발`, basis: "previous" })],
      notices: [notice],
    });
  });

  it("adds the notice to a posted day whose record marks a run previous", () => {
    // Act
    const day = toPublishedTimetableDay({ kind: "posted", runs: [run("10:00", { basis: "previous" })], periodClass: "vacation" });

    // Assert
    expect(day).toEqual({ entries: [entry(1, "10:00", { basis: "previous" })], notices: [VACATION_NOTICE] });
  });

  it.each([
    ["a posted day with no runs", { kind: "posted" as const, runs: [], periodClass: "semester" as const }],
    ["a carried day with no runs", { kind: "previous" as const, runs: [], periodClass: "vacation" as const }],
    ["a day whose period lies ahead", { kind: "none" as const }],
    ["a day after the service ended", { kind: "ended" as const }],
  ])("is no timetable on %s", (_name, periodDay) => {
    // Act & Assert
    expect(toPublishedTimetableDay(periodDay)).toBeUndefined();
  });
});
