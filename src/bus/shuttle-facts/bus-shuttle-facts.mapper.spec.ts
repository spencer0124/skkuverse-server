import type { AcademicPeriodName } from "../../calendar/calendar.types";
import type { PublishedRun, TermFacts } from "./bus-shuttle-facts.document";
import { toServiceTimetables, toSubjectId } from "./bus-shuttle-facts.mapper";
import type { PeriodDate, SubjectFacts } from "./bus-shuttle-facts.types";

const run = (time: string): PublishedRun => ({ time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null] });
const on = (date: string, weekday: number, academicPeriodName: AcademicPeriodName): PeriodDate => ({ date, weekday, academicPeriodName });

const SEMESTER2_2026: AcademicPeriodName = { year: 2026, kind: "semester2" };
const WINTER_2026: AcademicPeriodName = { year: 2026, kind: "winter" };
const SEMESTER1_2027: AcademicPeriodName = { year: 2027, kind: "semester1" };

describe("toSubjectId", () => {
  it.each([
    ["campus-jain", "shuttle.campus"],
    ["commute-gwanggyo", "shuttle.commute-gwanggyo"],
    ["fasttrack-inja", null],
    ["toString", null],
  ])("%s is published under %s", (serviceId, subjectId) => {
    expect(toSubjectId(serviceId)).toBe(subjectId);
  });
});

describe("toServiceTimetables", () => {
  const service = (id: string, time: string) => ({ id, boarding: [], fare: null, hours: [], notes: [], timetable: [{ days: [1], runs: [run(time)] }] });
  const published = (name: AcademicPeriodName, dates: TermFacts["dates"], ...services: TermFacts["services"]): SubjectFacts => ({
    status: "published",
    terms: [{ term: name, version: 1, facts: { title: "a term", dates, services, contacts: [], notes: [] } }],
    refusedTerms: [WINTER_2026],
  });
  const MONDAY = on("2026-12-14", 1, SEMESTER2_2026);
  const WINTER_MONDAY = on("2026-12-21", 1, WINTER_2026);

  it("answers a continuous service from its own timetable, and refuses a term its subject refused", () => {
    const subjects = new Map([["shuttle.campus", published(SEMESTER2_2026, null, service("campus-inja", "07:00"), service("campus-jain", "08:00"))]]);

    const timetables = toServiceTimetables("campus-jain", subjects);

    if (timetables.status !== "published" || timetables.operation !== "continuous") throw new Error(`answered ${timetables.status}`);
    expect(timetables.dayOn(MONDAY)).toEqual({ kind: "posted", runs: [run("08:00")] });
    expect(timetables.dayOn(WINTER_MONDAY)).toEqual({ kind: "refused" });
    expect([timetables.isNotPosted(SEMESTER1_2027), timetables.isNotPosted(SEMESTER2_2026)]).toEqual([true, false]);
  });

  it("answers a fixed-term service by the dates its term states", () => {
    const subjects = new Map([["shuttle.commute-jeongja", published(SEMESTER2_2026, { start: "2026-12-15", end: "2026-12-18" }, service("commute-jeongja", "07:45"))]]);

    const timetables = toServiceTimetables("commute-jeongja", subjects);

    if (timetables.status !== "published") throw new Error(`answered ${timetables.status}`);
    expect([timetables.operation, timetables.dayOn(MONDAY)]).toEqual(["fixed-term", { kind: "upcoming", start: "2026-12-15", runs: [run("07:45")] }]);
  });

  it.each([
    ["its subject holds no version", "campus-inja", { status: "unpublished" }],
    ["no subject publishes it", "fasttrack-inja", { status: "unpublished" }],
    ["its subject is refused", "commute-jeongja", { status: "refused" }],
  ])("answers a service's status when %s", (_name, serviceId, expected) => {
    const subjects = new Map<string, SubjectFacts>([
      ["shuttle.campus", { status: "unpublished" }],
      ["shuttle.commute-jeongja", { status: "refused" }],
    ]);

    expect(toServiceTimetables(serviceId, subjects)).toEqual(expected);
  });
});
