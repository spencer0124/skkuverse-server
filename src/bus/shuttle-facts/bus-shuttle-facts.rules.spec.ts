/**
 * Which timetable of a service's published periods serves a date (ADR 0015, D9): the period that covers it (a dated
 * period by its own dates, an academic period by the calendar's name for the date), else the most recent earlier
 * academic period of the date's own class (semester or vacation), else no runs while a period lies ahead, else the
 * service has ended. A day's runs are its weekday's pattern's, and a day with runs names the date's class.
 */
import type { AcademicPeriodName } from "../../calendar/calendar.types";
import type { PeriodKey, PublishedRun } from "./bus-shuttle-facts.document";
import { toPeriodDay } from "./bus-shuttle-facts.rules";
import type { ServicePeriod } from "./bus-shuttle-facts.types";

const run = (time: string): PublishedRun => ({ time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null], basis: "posted" });
const academic = (year: number, kind: AcademicPeriodName["kind"]): PeriodKey => ({ type: "academic", year, kind });
const everyWeekday = (period: PeriodKey, time: string): ServicePeriod => ({ period, patterns: [{ days: [1, 2, 3, 4, 5], runs: [run(time)] }] });

const SEMESTER2_2026: ServicePeriod = {
  period: academic(2026, "semester2"),
  patterns: [
    { days: [1, 2, 3, 4], runs: [run("07:00"), run("10:00")] },
    { days: [5], runs: [run("08:00")] },
  ],
};
const SUMMER_2025 = everyWeekday(academic(2025, "summer"), "09:00");
const WINTER_2025 = everyWeekday(academic(2025, "winter"), "09:30");
const SUMMER_2026 = everyWeekday(academic(2026, "summer"), "10:00");
const SEMESTER1_2027 = everyWeekday(academic(2027, "semester1"), "07:30");
const PILOT = everyWeekday({ type: "dated", start: "2026-10-19", end: "2026-12-18" }, "07:45");

const on = (date: string, weekday: number, year: number, kind: AcademicPeriodName["kind"]) => ({ date, weekday, academicPeriodName: { year, kind } });

describe("toPeriodDay", () => {
  it.each([
    ["a weekday of the period's first pattern", on("2026-12-17", 4, 2026, "semester2"), ["07:00", "10:00"]],
    ["the Friday of its second pattern", on("2026-12-18", 5, 2026, "semester2"), ["08:00"]],
    ["a weekday no pattern holds", on("2026-12-12", 6, 2026, "semester2"), []],
  ])("serves the covering academic period on %s, as posted", (_name, date, times) => {
    // Act
    const day = toPeriodDay([SUMMER_2026, SEMESTER2_2026], date);

    // Assert
    expect(day).toEqual({ kind: "posted", runs: times.map(run), periodClass: "semester" });
  });

  it.each([
    ["one day before it starts", "2026-10-18", 7, { kind: "none" }],
    ["its first day", "2026-10-19", 1, { kind: "posted", runs: [run("07:45")], periodClass: "semester" }],
    ["its last day", "2026-12-18", 5, { kind: "posted", runs: [run("07:45")], periodClass: "semester" }],
    ["one day after it ends", "2026-12-19", 6, { kind: "ended" }],
  ])("answers a dated period %s", (_name, date, weekday, expected) => {
    // Act
    const day = toPeriodDay([PILOT], on(date, weekday, 2026, "semester2"));

    // Assert
    expect(day).toEqual(expected);
  });

  it("serves the most recent vacation before a vacation the record does not hold, as previous", () => {
    // Act
    const day = toPeriodDay([SUMMER_2025, WINTER_2025, SUMMER_2026, SEMESTER2_2026], on("2026-12-21", 1, 2026, "winter"));

    // Assert
    expect(day).toEqual({ kind: "previous", runs: [run("10:00")], periodClass: "vacation" });
  });

  it("serves the most recent semester before a semester the record does not hold, as previous", () => {
    // Act
    const day = toPeriodDay([SUMMER_2026, SEMESTER2_2026], on("2027-03-05", 5, 2027, "semester1"));

    // Assert
    expect(day).toEqual({ kind: "previous", runs: [run("08:00")], periodClass: "semester" });
  });

  it("carries no period of the other kind, and none after the date", () => {
    // Act
    const day = toPeriodDay([SEMESTER2_2026, SEMESTER1_2027], on("2026-12-21", 1, 2026, "winter"));

    // Assert
    expect(day).toEqual({ kind: "none" });
  });

  it("answers ended when no period covers the date, none of its kind came before, and none lies ahead", () => {
    // Act
    const day = toPeriodDay([SEMESTER2_2026], on("2026-12-21", 1, 2026, "winter"));

    // Assert
    expect(day).toEqual({ kind: "ended" });
  });

  it("answers ended for a service the record holds no period of", () => {
    // Act & Assert
    expect(toPeriodDay([], on("2026-12-21", 1, 2026, "winter"))).toEqual({ kind: "ended" });
  });
});
