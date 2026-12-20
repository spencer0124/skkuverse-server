/**
 * Which state a service's day takes from its term records (ADR 0015, D9): a date matches the record of its own term
 * (the calendar names it). A `continuous` service with no record for the term is `notPosted` on the weekdays it usually
 * runs, and a posted term lists no run on a weekday its pattern leaves out. A `fixed-term` service matches only inside
 * its record's dates: `upcoming` before them, with that record's runs, `ended` after them. A term with no readable
 * version answers `refused`. No timetable is ever served from another term. A subject serves each term's newest
 * readable version, refuses a term with none, and is refused whole when a version cannot say its term.
 */
import type { AcademicPeriodName } from "../../calendar/calendar.types";
import type { PublishedRun, StoredTermVersion, TermFacts } from "./bus-shuttle-facts.document";
import { isTermNotPosted, toContinuousDay, toFixedTermDay, toServedKey, toSubjectFacts } from "./bus-shuttle-facts.rules";
import type { PeriodDate, ServiceRecords, ServiceTerm } from "./bus-shuttle-facts.types";

const run = (time: string): PublishedRun => ({ time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null] });
const term = (year: number, kind: AcademicPeriodName["kind"]): AcademicPeriodName => ({ year, kind });
const MONDAY_TO_FRIDAY = [1, 2, 3, 4, 5];
const weekdays = (name: AcademicPeriodName, time: string): ServiceTerm => ({ term: name, dates: null, patterns: [{ days: MONDAY_TO_FRIDAY, runs: [run(time)] }] });
const records = (terms: ServiceTerm[], refusedTerms: AcademicPeriodName[] = []): ServiceRecords => ({ terms, refusedTerms });
const on = (date: string, weekday: number, name: AcademicPeriodName): PeriodDate => ({ date, weekday, academicPeriodName: name });

const SEMESTER2_2026 = term(2026, "semester2");
const WINTER_2026 = term(2026, "winter");
const SEMESTER1_2027 = term(2027, "semester1");

const SEMESTER2: ServiceTerm = {
  term: SEMESTER2_2026,
  dates: null,
  patterns: [
    { days: [1, 2, 3, 4], runs: [run("07:00"), run("10:00")] },
    { days: [5], runs: [run("08:00")] },
  ],
};
const WINTER: ServiceTerm = weekdays(WINTER_2026, "10:00");

describe("toContinuousDay", () => {
  it.each([
    ["a weekday of the first pattern", on("2026-12-17", 4, SEMESTER2_2026), [run("07:00"), run("10:00")]],
    ["the Friday of the second pattern", on("2026-12-18", 5, SEMESTER2_2026), [run("08:00")]],
  ])("serves the term's own runs on %s", (_name, date, runs) => {
    // Act
    const day = toContinuousDay(records([SEMESTER2, WINTER]), MONDAY_TO_FRIDAY, date);

    // Assert
    expect(day).toEqual({ kind: "posted", runs });
  });

  it("leaves out a weekday that no pattern of a posted term holds", () => {
    // Act
    const day = toContinuousDay(records([SEMESTER2]), MONDAY_TO_FRIDAY, on("2026-12-12", 6, SEMESTER2_2026));

    // Assert
    expect(day).toEqual({ kind: "hidden" });
  });

  it("leaves out a weekday whose pattern lists no run", () => {
    // Arrange
    const noRuns: ServiceTerm = { term: SEMESTER2_2026, dates: null, patterns: [{ days: [1], runs: [] }] };

    // Act
    const day = toContinuousDay(records([noRuns]), MONDAY_TO_FRIDAY, on("2026-12-14", 1, SEMESTER2_2026));

    // Assert
    expect(day).toEqual({ kind: "hidden" });
  });

  it("answers notPosted, naming the term, for a term with no record, and serves no earlier term in its place", () => {
    // Act
    const day = toContinuousDay(records([weekdays(term(2026, "summer"), "10:00"), SEMESTER2]), MONDAY_TO_FRIDAY, on("2026-12-21", 1, WINTER_2026));

    // Assert
    expect(day).toEqual({ kind: "notPosted", term: WINTER_2026 });
  });

  it("serves a later term's record from that term's first day, and no earlier day", () => {
    // Arrange
    const posted = records([SEMESTER2, weekdays(SEMESTER1_2027, "07:30")]);

    // Act
    const winterDay = toContinuousDay(posted, MONDAY_TO_FRIDAY, on("2027-02-26", 5, WINTER_2026));
    const firstDay = toContinuousDay(posted, MONDAY_TO_FRIDAY, on("2027-03-02", 2, SEMESTER1_2027));

    // Assert
    expect(winterDay).toEqual({ kind: "notPosted", term: WINTER_2026 });
    expect(firstDay).toEqual({ kind: "posted", runs: [run("07:30")] });
  });

  it.each([
    ["a usual weekday", 1, { kind: "notPosted", term: WINTER_2026 }],
    ["the last usual weekday", 5, { kind: "notPosted", term: WINTER_2026 }],
    ["a weekday the service does not usually run", 6, { kind: "hidden" }],
    ["another weekday the service does not usually run", 7, { kind: "hidden" }],
  ])("lists a term with no record as notPosted only on a usual weekday: %s", (_name, weekday, expected) => {
    // Act
    const day = toContinuousDay(records([SEMESTER2]), MONDAY_TO_FRIDAY, on("2026-12-21", weekday, WINTER_2026));

    // Assert
    expect(day).toEqual(expected);
  });

  it("takes the usual weekdays from its argument, never from a fixed pair of days", () => {
    // Act
    const saturdays = toContinuousDay(records([]), [6], on("2026-12-26", 6, WINTER_2026));
    const monday = toContinuousDay(records([]), [6], on("2026-12-21", 1, WINTER_2026));

    // Assert
    expect([saturdays, monday]).toEqual([{ kind: "notPosted", term: WINTER_2026 }, { kind: "hidden" }]);
  });

  it("answers refused for a term that no readable version holds, whether or not the service usually runs", () => {
    // Act
    const day = toContinuousDay(records([SEMESTER2], [WINTER_2026]), MONDAY_TO_FRIDAY, on("2026-12-21", 1, WINTER_2026));

    // Assert
    expect(day).toEqual({ kind: "refused" });
  });
});

describe("isTermNotPosted", () => {
  it.each([
    ["a term with no record", [SEMESTER2], [], WINTER_2026, true],
    ["a term with a record", [SEMESTER2, WINTER], [], WINTER_2026, false],
    ["a term that no readable version holds", [SEMESTER2], [WINTER_2026], WINTER_2026, false],
  ])("answers %s", (_name, terms, refusedTerms, name, expected) => {
    // Act & Assert
    expect(isTermNotPosted(records(terms, refusedTerms), name)).toBe(expected);
  });
});

const PILOT: ServiceTerm = {
  term: SEMESTER2_2026,
  dates: { start: "2026-10-19", end: "2026-12-18" },
  patterns: [{ days: MONDAY_TO_FRIDAY, runs: [run("07:45")] }],
};

describe("toFixedTermDay", () => {
  it.each([
    ["its first day", "2026-10-19", 1, { kind: "posted", runs: [run("07:45")] }],
    ["its last day", "2026-12-18", 5, { kind: "posted", runs: [run("07:45")] }],
    ["one day before it starts", "2026-10-18", 7, { kind: "hidden" }],
    ["one weekday before it starts", "2026-10-16", 5, { kind: "upcoming", start: "2026-10-19", runs: [run("07:45")] }],
    ["one day after it ends", "2026-12-19", 6, { kind: "ended" }],
    ["a weekday after it ends", "2026-12-21", 1, { kind: "ended" }],
  ])("answers a dated record %s", (_name, date, weekday, expected) => {
    // Act
    const day = toFixedTermDay(records([PILOT]), on(date, weekday, date <= "2026-12-18" ? SEMESTER2_2026 : WINTER_2026));

    // Assert
    expect(day).toEqual(expected);
  });

  it("answers upcoming with the record's runs, so the rider can read the timetable before it starts", () => {
    // Act
    const day = toFixedTermDay(records([PILOT]), on("2026-10-12", 1, SEMESTER2_2026));

    // Assert
    expect(day).toEqual({ kind: "upcoming", start: "2026-10-19", runs: [run("07:45")] });
  });

  it("leaves out a weekday that the upcoming record lists no run on", () => {
    // Act
    const day = toFixedTermDay(records([PILOT]), on("2026-10-17", 6, SEMESTER2_2026));

    // Assert
    expect(day).toEqual({ kind: "hidden" });
  });

  it("answers upcoming from the nearest record that starts after the date", () => {
    // Arrange
    const next: ServiceTerm = { term: SEMESTER1_2027, dates: { start: "2027-03-02", end: "2027-06-19" }, patterns: [{ days: MONDAY_TO_FRIDAY, runs: [run("08:15")] }] };

    // Act
    const day = toFixedTermDay(records([next, PILOT]), on("2026-12-21", 1, WINTER_2026));

    // Assert
    expect(day).toEqual({ kind: "upcoming", start: "2027-03-02", runs: [run("08:15")] });
  });

  it("matches only inside the record's dates, never by the date's term alone", () => {
    // Act
    const day = toFixedTermDay(records([PILOT]), on("2026-12-21", 1, SEMESTER2_2026));

    // Assert
    expect(day).toEqual({ kind: "ended" });
  });

  it("answers ended for a service whose records state no date", () => {
    // Act
    const day = toFixedTermDay(records([weekdays(SEMESTER2_2026, "07:45")]), on("2026-12-17", 4, SEMESTER2_2026));

    // Assert
    expect(day).toEqual({ kind: "ended" });
  });

  it("answers refused for a term that no readable version holds", () => {
    // Act
    const day = toFixedTermDay(records([], [SEMESTER2_2026]), on("2026-10-20", 2, SEMESTER2_2026));

    // Assert
    expect(day).toEqual({ kind: "refused" });
  });
});

const facts = (title: string): TermFacts => ({ title, dates: null, services: [], contacts: [], notes: [] });
const version = (name: AcademicPeriodName, number: number, readable = true): StoredTermVersion => ({ term: name, version: number, facts: readable ? facts(`${name.year} v${number}`) : null });

describe("toSubjectFacts", () => {
  it("answers unpublished when the subject holds no version", () => {
    // Act & Assert
    expect(toSubjectFacts([])).toEqual({ status: "unpublished" });
  });

  it("serves each term's newest version", () => {
    // Act
    const subject = toSubjectFacts([version(WINTER_2026, 3), version(SEMESTER2_2026, 2), version(WINTER_2026, 2), version(SEMESTER2_2026, 1)]);

    // Assert
    expect(subject).toEqual({
      status: "published",
      terms: [
        { term: WINTER_2026, version: 3, facts: facts("2026 v3") },
        { term: SEMESTER2_2026, version: 2, facts: facts("2026 v2") },
      ],
      refusedTerms: [],
    });
  });

  it("passes over a newer version it refuses, so the term's last good version keeps serving", () => {
    // Act
    const subject = toSubjectFacts([version(SEMESTER2_2026, 3, false), version(SEMESTER2_2026, 2, false), version(SEMESTER2_2026, 1)]);

    // Assert
    expect(subject).toEqual({ status: "published", terms: [{ term: SEMESTER2_2026, version: 1, facts: facts("2026 v1") }], refusedTerms: [] });
  });

  it("refuses a term that no version reads, and serves the others", () => {
    // Act
    const subject = toSubjectFacts([version(SEMESTER1_2027, 1, false), version(SEMESTER2_2026, 1)]);

    // Assert
    expect(subject).toEqual({ status: "published", terms: [{ term: SEMESTER2_2026, version: 1, facts: facts("2026 v1") }], refusedTerms: [SEMESTER1_2027] });
  });

  it("refuses the subject when a version cannot say its term", () => {
    // Act
    const subject = toSubjectFacts([version(SEMESTER2_2026, 1), { term: null, version: null, facts: null }]);

    // Assert
    expect(subject).toEqual({ status: "refused" });
  });
});

describe("toServedKey", () => {
  it("names each served version and each refused term, so a new version moves the key", () => {
    // Arrange
    const before = toSubjectFacts([version(SEMESTER2_2026, 1), version(SEMESTER1_2027, 1, false)]);
    const after = toSubjectFacts([version(SEMESTER2_2026, 2), version(SEMESTER2_2026, 1), version(SEMESTER1_2027, 1, false)]);

    // Act & Assert
    expect([toServedKey(before), toServedKey(after)]).toEqual(["2026-semester2:1,2027-semester1:refused", "2026-semester2:2,2027-semester1:refused"]);
  });

  it.each([["unpublished"], ["refused"]] as const)("names a %s subject by its status", (status) => {
    // Act & Assert
    expect(toServedKey({ status })).toBe(status);
  });
});
