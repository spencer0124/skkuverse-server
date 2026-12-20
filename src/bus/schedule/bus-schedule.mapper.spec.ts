/**
 * The state and runs a date's timetable gives its day (ADR 0015, D9). A stored pattern's entries are served as stored.
 * A posted day's runs are numbered from 1 and carry no notice. A term the school has not posted gives a `notPosted` day
 * with no run: one notice that names the term and links the page the school posts on. A service not yet started gives
 * an `upcoming` day: its runs and a notice with the date it starts, weekday included. An ended service gives an `ended`
 * day with no run. A posted term's weekday with no run is no timetable, so the day is left out.
 */
import type { PublishedRun } from "../shuttle-facts/bus-shuttle-facts.document";
import type { BusScheduleDoc } from "./bus-schedule.document";
import { toPublishedTimetableDay, toStoredTimetableDay } from "./bus-schedule.mapper";

const run = (time: string, overrides: Partial<PublishedRun> = {}): PublishedRun => ({ time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null], ...overrides });
const entry = (index: number, time: string, overrides: Record<string, unknown> = {}) => ({ index, time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null], ...overrides });
const POSTING_LINK = { actionType: "external", actionValue: "https://www.skku.edu/skku/campus/support/welfare_12.do" };

describe("toStoredTimetableDay", () => {
  it("serves a stored pattern's entries as stored", () => {
    // Arrange
    const stored = { index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] };
    const pattern: BusScheduleDoc = { serviceId: "campus-inja", patternId: "weekday", days: [1], entries: [stored] };

    // Act & Assert
    expect(toStoredTimetableDay(pattern)).toEqual({ display: "schedule", entries: [stored], notices: [] });
  });

  it("is no timetable when no pattern applies", () => {
    // Act & Assert
    expect(toStoredTimetableDay(undefined)).toBeUndefined();
  });
});

describe("toPublishedTimetableDay", () => {
  it("numbers a posted day's runs, with no notice", () => {
    // Act
    const day = toPublishedTimetableDay({ kind: "posted", runs: [run("07:00"), run("10:00", { notes: "양재역 07:45" })] });

    // Assert
    expect(day).toEqual({ display: "schedule", entries: [entry(1, "07:00"), entry(2, "10:00", { notes: "양재역 07:45" })], notices: [] });
  });

  it.each([
    ["2027년 1학기", { year: 2027, kind: "semester1" as const }],
    ["2027년 하계방학", { year: 2027, kind: "summer" as const }],
    ["2027년 2학기", { year: 2027, kind: "semester2" as const }],
    ["2026년 동계방학", { year: 2026, kind: "winter" as const }],
  ])("gives a term with no record a notPosted day naming %s, with the posting page to open", (termName, term) => {
    // Act
    const day = toPublishedTimetableDay({ kind: "notPosted", term });

    // Assert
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
    // Act
    const day = toPublishedTimetableDay({ kind: "upcoming", start, runs: [run("07:45"), run("09:20")] });

    // Assert
    expect(day).toEqual({ display: "upcoming", entries: [entry(1, "07:45"), entry(2, "09:20")], notices: [{ style: "info", text, source: "service" }] });
  });

  it("gives an ended service an ended day with no run and one notice", () => {
    // Act
    const day = toPublishedTimetableDay({ kind: "ended" });

    // Assert
    expect(day).toEqual({ display: "ended", entries: [], notices: [{ style: "info", text: "운행이 종료되었습니다", source: "service" }] });
  });

  it.each([
    ["a posted term's weekday with no run", { kind: "hidden" as const }],
    ["a posted day that lists no run", { kind: "posted" as const, runs: [] }],
  ])("is no timetable on %s", (_name, day) => {
    // Act & Assert
    expect(toPublishedTimetableDay(day)).toBeUndefined();
  });
});
