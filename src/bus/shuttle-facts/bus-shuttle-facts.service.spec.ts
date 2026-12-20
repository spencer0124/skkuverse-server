/**
 * BusShuttleFactsService over an in-memory term version store and a fixed clock: the published shuttle facts each
 * timetable reads (umbrella ADR 0015, D1 and D3). Each term serves its newest version the mirror reads; a newer one it
 * refuses is passed over, so the term's last good version keeps serving, and a term with no readable version answers
 * `refused` for its own dates alone. A subject with no version is unpublished, and so is a service no subject
 * publishes. A published service resolves a date over the terms of its subject that list it, by its operation: a
 * `continuous` service answers `notPosted` for a term with no record, and a `fixed-term` one `upcoming` or `ended`
 * around its dates. The read is cached for DATASET_CACHE_TTL_MS, kept through a failed reload, and unavailable (503)
 * when no read ever succeeded; `revisionKey` names each subject's served versions.
 *
 * The cached loader reads `Date.now()`, so the TTL is crossed with Jest's fake system time.
 */
jest.mock("../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

import { asTermVersion, campusTermVersions, commuteTermVersions, shuttleTermVersion, storedShuttleFactsRepository } from "../../../__tests__/helpers/bus/shuttle-facts";
import type { FakeBusShuttleFactsRepository } from "../../../__tests__/helpers/fakes/bus/bus-shuttle-facts.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { Clock } from "../../infra/clock";
import logger from "../../infra/logger";
import { DATASET_CACHE_TTL_MS } from "../../shared/dataset.constants";
import type { BusShuttleFactsRepository } from "./bus-shuttle-facts.repository";
import { BusShuttleFactsService } from "./bus-shuttle-facts.service";
import type { PeriodDate, ServiceTimetables } from "./bus-shuttle-facts.types";

const NOW = new Date("2026-12-18T03:00:00.000Z");
const clock: Clock = { now: () => NOW };
const mockedLogger = logger as unknown as Record<"error", jest.Mock>;
const readFailures = () => mockedLogger.error.mock.calls.filter(([fields]) => fields?.event === "bus.shuttle_facts.read_failed");

const serviceOver = (repository: FakeBusShuttleFactsRepository) => new BusShuttleFactsService(asReal<BusShuttleFactsRepository>(repository), clock);

const SEMESTER2 = { year: 2026, kind: "semester2" } as const;
const SUMMER = { year: 2026, kind: "summer" } as const;
const WINTER = { year: 2026, kind: "winter" } as const;

/** The campus second semester with the first campus-inja run of its Monday-to-Thursday pattern moved to `time`. */
function campusSemester2(version: number, time: string): Record<string, any> {
  const doc = shuttleTermVersion("shuttle.campus", SEMESTER2, version);
  doc.facts.services[0].timetable[0].runs[0].time = time;
  return doc;
}

const WINTER_MONDAY: PeriodDate = { date: "2026-12-21", weekday: 1, academicPeriodName: WINTER };
const SEMESTER_THURSDAY: PeriodDate = { date: "2026-12-17", weekday: 4, academicPeriodName: SEMESTER2 };

/** The time of the first campus-inja run of the second semester's Thursday, or the status or day kind that says why none. */
function thursdayTime(timetables: ServiceTimetables): string | undefined {
  if (timetables.status !== "published") return timetables.status;
  const day = timetables.dayOn(SEMESTER_THURSDAY);
  return day.kind === "posted" ? day.runs[0]?.time : day.kind;
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("BusShuttleFactsService.current", () => {
  it("answers unpublished for every service while no subject has a term version", async () => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository());

    // Act
    const facts = await service.current();

    // Assert
    expect(["campus-inja", "commute-jeongja", "fasttrack-inja"].map((id) => facts.timetablesOf(id))).toEqual(Array(3).fill({ status: "unpublished" }));
  });

  it("resolves a service's dates over the terms of its subject, and leaves the other subjects' services unpublished", async () => {
    // Arrange
    const [, semester2] = campusTermVersions();
    const service = serviceOver(storedShuttleFactsRepository(...campusTermVersions()));

    // Act
    const facts = await service.current();
    const jain = facts.timetablesOf("campus-jain");

    // Assert
    expect(jain.status === "published" && [jain.operation, jain.dayOn(SEMESTER_THURSDAY), jain.dayOn(WINTER_MONDAY)]).toEqual([
      "continuous",
      { kind: "posted", runs: semester2!.facts.services[1].timetable[0].runs },
      { kind: "notPosted", term: WINTER },
    ]);
    expect(facts.timetablesOf("commute-jeongja")).toEqual({ status: "unpublished" });
    expect(facts.timetablesOf("fasttrack-inja")).toEqual({ status: "unpublished" });
  });

  it("serves a fixed-term service by the dates its term states", async () => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository(...commuteTermVersions("jeongja")));

    // Act
    const jeongja = (await service.current()).timetablesOf("commute-jeongja");

    // Assert
    expect(jeongja.status === "published" && [jeongja.operation, jeongja.dayOn({ date: "2026-10-19", weekday: 1, academicPeriodName: SEMESTER2 }).kind, jeongja.dayOn({ date: "2026-12-21", weekday: 1, academicPeriodName: WINTER }).kind]).toEqual([
      "fixed-term",
      "posted",
      "ended",
    ]);
  });

  it("ignores a timetable of a service another subject publishes", async () => {
    // Arrange
    const campus = campusSemester2(1, "10:00");
    campus.facts.services[0].id = "commute-jeongja";
    const service = serviceOver(storedShuttleFactsRepository(campus));

    // Act
    const facts = await service.current();

    // Assert
    expect(facts.timetablesOf("commute-jeongja")).toEqual({ status: "unpublished" });
    expect(thursdayTime(facts.timetablesOf("campus-inja"))).toBe("notPosted");
  });

  it("serves the term's newest version", async () => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository(campusSemester2(1, "10:00"), campusSemester2(3, "10:10"), campusSemester2(2, "10:05")));

    // Act
    const facts = await service.current();

    // Assert
    expect(thursdayTime(facts.timetablesOf("campus-inja"))).toBe("10:10");
  });

  it("serves each term from its own newest version", async () => {
    // Arrange
    const winter = asTermVersion(campusSemester2(1, "09:00"), WINTER, 1, { title: "2026년 동계방학" });
    const service = serviceOver(storedShuttleFactsRepository(campusSemester2(2, "10:05"), winter, campusSemester2(1, "10:00")));

    // Act
    const facts = await service.current();
    const inja = facts.timetablesOf("campus-inja");

    // Assert
    expect(inja.status === "published" && [inja.dayOn(SEMESTER_THURSDAY), inja.dayOn({ ...WINTER_MONDAY, weekday: 4 })].map((day) => day.kind === "posted" && day.runs[0]?.time)).toEqual(["10:05", "09:00"]);
    expect(facts.revisionKey).toContain("shuttle.campus@2026-semester2:2,2026-winter:1");
  });

  it("passes over newer versions the mirror refuses, so the term's last good version keeps serving", async () => {
    // Arrange
    const refused = campusSemester2(3, "25:00");
    const noFacts = { ...campusSemester2(2, "10:05"), facts: { title: "2026년 2학기" } };
    const service = serviceOver(storedShuttleFactsRepository(campusSemester2(1, "10:00"), noFacts, refused));

    // Act
    const facts = await service.current();

    // Assert
    expect(thursdayTime(facts.timetablesOf("campus-inja"))).toBe("10:00");
    expect(facts.revisionKey).toContain("shuttle.campus@2026-semester2:1");
  });

  it("answers refused for the dates of a term no version of which reads, and keeps serving the others", async () => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository(campusSemester2(1, "25:00"), asTermVersion(campusSemester2(1, "09:00"), SUMMER, 1)));

    // Act
    const facts = await service.current();
    const inja = facts.timetablesOf("campus-inja");

    // Assert
    expect(inja.status === "published" && [inja.dayOn(SEMESTER_THURSDAY).kind, inja.dayOn({ date: "2026-07-02", weekday: 4, academicPeriodName: SUMMER }).kind]).toEqual(["refused", "posted"]);
    expect(facts.timetablesOf("commute-jeongja")).toEqual({ status: "unpublished" });
  });

  it("answers refused for the subject's services when a version cannot say its term", async () => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository(campusSemester2(1, "10:00"), { ...campusSemester2(2, "25:00"), version: "2" }));

    // Act
    const facts = await service.current();

    // Assert
    expect(facts.timetablesOf("campus-inja")).toEqual({ status: "refused" });
    expect(facts.timetablesOf("commute-jeongja")).toEqual({ status: "unpublished" });
  });

  it("serves a new version once the TTL passes, under a new revision key", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const repository = storedShuttleFactsRepository(campusSemester2(1, "10:00"));
    const service = serviceOver(repository);
    const before = await service.current();
    repository.store(campusSemester2(2, "10:05"));

    // Act
    jest.setSystemTime(NOW.getTime() + DATASET_CACHE_TTL_MS - 1);
    const beforeTtl = await service.current();
    jest.setSystemTime(NOW.getTime() + DATASET_CACHE_TTL_MS);
    const atTtl = await service.current();

    // Assert
    expect(beforeTtl.revisionKey).toBe(before.revisionKey);
    expect(thursdayTime(atTtl.timetablesOf("campus-inja"))).toBe("10:05");
    expect(atTtl.revisionKey).not.toBe(before.revisionKey);
  });

  it("keeps serving the last good read when a reload fails", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const repository = storedShuttleFactsRepository(campusSemester2(1, "10:00"));
    const service = serviceOver(repository);
    const good = await service.current();
    repository.failWith = new Error("server selection timed out");

    // Act
    jest.setSystemTime(NOW.getTime() + DATASET_CACHE_TTL_MS);
    const afterFailure = await service.current();

    // Assert
    expect(afterFailure.revisionKey).toBe(good.revisionKey);
    expect(thursdayTime(afterFailure.timetablesOf("campus-inja"))).toBe("10:00");
  });

  it("answers SHUTTLE_FACTS_UNAVAILABLE (503) on a first read that fails, logging the failure", async () => {
    // Arrange
    const repository = storedShuttleFactsRepository(campusSemester2(1, "10:00"));
    const failure = new Error("server selection timed out");
    repository.failWith = failure;

    // Act & Assert
    await expect(serviceOver(repository).current()).rejects.toMatchObject({ code: "SHUTTLE_FACTS_UNAVAILABLE", httpStatus: 503 });
    expect(readFailures()).toEqual([[expect.objectContaining({ err: failure }), expect.any(String)]]);
  });
});
