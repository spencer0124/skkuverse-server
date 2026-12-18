/**
 * BusShuttleFactsService over an in-memory revision store and a fixed clock: the published shuttle facts each
 * timetable reads (umbrella ADR 0015, D1 and D3). Each subject serves its newest revision the mirror reads; a newer
 * one it refuses is passed over, so the last good revision keeps serving, and a subject whose every revision is
 * refused answers `refused` rather than let its services fall back to their stored patterns. A subject with no
 * revision is unpublished, and so is a service no subject publishes. A published service resolves a date over the
 * periods of its subject's record that hold its timetable. The read is cached for DATASET_CACHE_TTL_MS, kept through a failed reload, and
 * unavailable (503) when no read ever succeeded; `revisionKey` names each subject's served revision.
 *
 * The cached loader reads `Date.now()`, so the TTL is crossed with Jest's fake system time.
 */
jest.mock("../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

import { shuttleRevision, storedShuttleFactsRepository } from "../../../__tests__/helpers/bus/shuttle-facts";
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

/** The campus revision with the first campus-inja run of its summer vacation moved to `time`. */
function campusWithSummerInja(revision: number, time: string): Record<string, any> {
  const doc = shuttleRevision("shuttle.campus", revision);
  doc.facts.periods[0].timetables[0].patterns[0].runs[0].time = time;
  return doc;
}

const WINTER_MONDAY: PeriodDate = { date: "2026-12-21", weekday: 1, academicPeriodName: { year: 2026, kind: "winter" } };
const SEMESTER_THURSDAY: PeriodDate = { date: "2026-12-17", weekday: 4, academicPeriodName: { year: 2026, kind: "semester2" } };

/** The time of the first campus-inja run on the first Monday of the 2026 winter vacation, carried from the summer. */
function summerInjaTime(timetables: ServiceTimetables): string | undefined {
  if (timetables.status !== "published") return timetables.status;
  const day = timetables.dayOn(WINTER_MONDAY);
  return "runs" in day ? day.runs[0]?.time : day.kind;
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("BusShuttleFactsService.current", () => {
  it("answers unpublished for every service while no subject has a revision", async () => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository());

    // Act
    const facts = await service.current();

    // Assert
    expect(["campus-inja", "commute-jeongja", "fasttrack-inja"].map((id) => facts.timetablesOf(id))).toEqual(Array(3).fill({ status: "unpublished" }));
  });

  it("resolves a service's dates over its subject's record, and leaves the other subjects' services unpublished", async () => {
    // Arrange
    const campus = shuttleRevision("shuttle.campus");
    const service = serviceOver(storedShuttleFactsRepository(campus));

    // Act
    const facts = await service.current();
    const jain = facts.timetablesOf("campus-jain");

    // Assert
    expect(jain.status === "published" && [jain.dayOn(SEMESTER_THURSDAY), jain.dayOn(WINTER_MONDAY)]).toEqual([
      { kind: "posted", runs: campus.facts.periods[1].timetables[1].patterns[0].runs, periodClass: "semester" },
      { kind: "previous", runs: campus.facts.periods[0].timetables[1].patterns[0].runs, periodClass: "vacation" },
    ]);
    expect(facts.timetablesOf("commute-jeongja")).toEqual({ status: "unpublished" });
    expect(facts.timetablesOf("fasttrack-inja")).toEqual({ status: "unpublished" });
  });

  it("ignores a timetable of a service another subject publishes", async () => {
    // Arrange
    const campus = shuttleRevision("shuttle.campus");
    campus.facts.periods[0].timetables[0].service = "commute-jeongja";
    const service = serviceOver(storedShuttleFactsRepository(campus));

    // Act
    const facts = await service.current();

    // Assert
    expect(facts.timetablesOf("commute-jeongja")).toEqual({ status: "unpublished" });
    expect(summerInjaTime(facts.timetablesOf("campus-inja"))).toBe("ended");
  });

  it("serves the subject's newest revision", async () => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository(campusWithSummerInja(1, "10:00"), campusWithSummerInja(3, "10:10"), campusWithSummerInja(2, "10:05")));

    // Act
    const facts = await service.current();

    // Assert
    expect(summerInjaTime(facts.timetablesOf("campus-inja"))).toBe("10:10");
  });

  it("passes over newer revisions the mirror refuses, so the last good revision keeps serving", async () => {
    // Arrange
    const refused = campusWithSummerInja(3, "25:00");
    const noFacts = { ...campusWithSummerInja(2, "10:05"), facts: { periods: [] } };
    const service = serviceOver(storedShuttleFactsRepository(campusWithSummerInja(1, "10:00"), noFacts, refused));

    // Act
    const facts = await service.current();

    // Assert
    expect(summerInjaTime(facts.timetablesOf("campus-inja"))).toBe("10:00");
    expect(facts.revisionKey).toContain("shuttle.campus@1");
  });

  it.each([
    ["every revision is refused", [campusWithSummerInja(1, "25:00"), campusWithSummerInja(2, "24:00")]],
    ["the newest refused revision has no revision number to pass over it by", [campusWithSummerInja(1, "10:00"), { ...campusWithSummerInja(2, "25:00"), revision: "2" }]],
  ])("answers refused for the subject's services when %s", async (_name, docs) => {
    // Arrange
    const service = serviceOver(storedShuttleFactsRepository(...docs));

    // Act
    const facts = await service.current();

    // Assert
    expect(facts.timetablesOf("campus-inja")).toEqual({ status: "refused" });
    expect(facts.timetablesOf("commute-jeongja")).toEqual({ status: "unpublished" });
  });

  it("serves a new revision once the TTL passes, under a new revision key", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const repository = storedShuttleFactsRepository(campusWithSummerInja(1, "10:00"));
    const service = serviceOver(repository);
    const before = await service.current();
    repository.store(campusWithSummerInja(2, "10:05"));

    // Act
    jest.setSystemTime(NOW.getTime() + DATASET_CACHE_TTL_MS - 1);
    const beforeTtl = await service.current();
    jest.setSystemTime(NOW.getTime() + DATASET_CACHE_TTL_MS);
    const atTtl = await service.current();

    // Assert
    expect(beforeTtl.revisionKey).toBe(before.revisionKey);
    expect(summerInjaTime(atTtl.timetablesOf("campus-inja"))).toBe("10:05");
    expect(atTtl.revisionKey).not.toBe(before.revisionKey);
  });

  it("keeps serving the last good read when a reload fails", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const repository = storedShuttleFactsRepository(campusWithSummerInja(1, "10:00"));
    const service = serviceOver(repository);
    const good = await service.current();
    repository.failWith = new Error("server selection timed out");

    // Act
    jest.setSystemTime(NOW.getTime() + DATASET_CACHE_TTL_MS);
    const afterFailure = await service.current();

    // Assert
    expect(afterFailure.revisionKey).toBe(good.revisionKey);
    expect(summerInjaTime(afterFailure.timetablesOf("campus-inja"))).toBe("10:00");
  });

  it("answers SHUTTLE_FACTS_UNAVAILABLE (503) on a first read that fails, logging the failure", async () => {
    // Arrange
    const repository = storedShuttleFactsRepository(campusWithSummerInja(1, "10:00"));
    const failure = new Error("server selection timed out");
    repository.failWith = failure;

    // Act & Assert
    await expect(serviceOver(repository).current()).rejects.toMatchObject({ code: "SHUTTLE_FACTS_UNAVAILABLE", httpStatus: 503 });
    expect(readFailures()).toEqual([[expect.objectContaining({ err: failure }), expect.any(String)]]);
  });
});
