/**
 * BusShuttleFactsRepository's driver call: the read of every version of a subject's term records
 * (which FakeBusShuttleFactsRepository follows), projected, sorted newest first and bounded; the parse through the
 * mirror of the vendored schema; a refused version, answered by its term and number with no facts and raised as a log
 * line and a Sentry Issue once an hour; a document whose term or number cannot be read, answered with neither; and a
 * failed read, wrapped so the service can tell it from a fault.
 */
const toArray = jest.fn();
const find = jest.fn(() => ({ toArray }));
const mongoCollection = jest.fn(() => ({ find }));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);
jest.mock("@sentry/nestjs", () => ({ captureException: jest.fn() }));
jest.mock("../../infra/mongo", () => ({
  ...jest.requireActual("../../infra/mongo"),
  mongoCollection: (...args: unknown[]) => mongoCollection(...(args as [])),
}));

import * as Sentry from "@sentry/nestjs";
import { shuttleTermVersion } from "../../../__tests__/helpers/bus/shuttle-facts";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { BusShuttleFactsReadError, BusShuttleFactsTermVersionRefusedError } from "./bus-shuttle-facts.error";
import { BusShuttleFactsRepository } from "./bus-shuttle-facts.repository";

const PROJECTION = { _id: 0, subject: 1, term: 1, version: 1, facts: 1 };
const SEMESTER2 = { year: 2026, kind: "semester2" } as const;
const refusals = () => mockLogger.error.mock.calls.filter(([fields]) => fields?.event === "bus.shuttle_revision.refused").map(([fields]) => fields);

/** The campus second semester as the read projects it. */
function projected(version = 1): Record<string, any> {
  const { subject, term, facts } = shuttleTermVersion("shuttle.campus", SEMESTER2, version);
  return { subject, term, version, facts };
}

beforeEach(() => {
  jest.clearAllMocks();
  toArray.mockResolvedValue([]);
});

describe("BusShuttleFactsRepository.listTermVersions", () => {
  it("reads the subject's versions, projected, newest first and bounded", async () => {
    // Act
    await new BusShuttleFactsRepository().listTermVersions("shuttle.campus");

    // Assert
    expect(mongoCollection).toHaveBeenCalledWith(config.mongo.dbName, "content_terms");
    expect(find).toHaveBeenCalledWith({ subject: "shuttle.campus" }, { projection: PROJECTION, sort: { version: -1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("answers no version when the subject has none", async () => {
    // Act & Assert
    await expect(new BusShuttleFactsRepository().listTermVersions("shuttle.campus")).resolves.toEqual([]);
  });

  it("answers each version's term, number and facts, parsed, in the order stored", async () => {
    // Arrange
    const newest = projected(2);
    const oldest = projected(1);
    toArray.mockResolvedValue([newest, oldest]);

    // Act
    const versions = await new BusShuttleFactsRepository().listTermVersions("shuttle.campus");

    // Assert
    expect(versions).toEqual([
      { term: SEMESTER2, version: 2, facts: newest.facts },
      { term: SEMESTER2, version: 1, facts: oldest.facts },
    ]);
  });

  it("answers a refused version by its term and number with no facts, logging and raising it once an hour", async () => {
    // Arrange
    const stored = projected(2);
    stored.facts.services[0].timetable[0].runs[0].time = "25:00";
    toArray.mockResolvedValue([stored]);
    const repository = new BusShuttleFactsRepository();

    // Act
    const first = await repository.listTermVersions("shuttle.campus");
    await repository.listTermVersions("shuttle.campus");

    // Assert
    expect(first).toEqual([{ term: SEMESTER2, version: 2, facts: null }]);
    expect(refusals()).toEqual([
      expect.objectContaining({ subject: "shuttle.campus", term: SEMESTER2, version: 2, issues: [expect.stringContaining("facts.services.0.timetable.0.runs.0.time")] }),
    ]);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(jest.mocked(Sentry.captureException).mock.calls[0]![0]).toBeInstanceOf(BusShuttleFactsTermVersionRefusedError);
  });

  it.each([
    ["a version written as text", { version: "2" }],
    ["a term of an unknown kind", { term: { year: 2026, kind: "fall" } }],
  ])("answers %s with neither a term nor a number, so nothing can pass over it", async (_name, patch) => {
    // Arrange
    toArray.mockResolvedValue([{ ...projected(), ...patch }]);

    // Act & Assert
    await expect(new BusShuttleFactsRepository().listTermVersions("shuttle.campus")).resolves.toEqual([{ term: null, version: null, facts: null }]);
  });

  it("wraps a failed read so the caller can tell it from a fault", async () => {
    // Arrange
    const failure = new Error("server selection timed out");
    toArray.mockRejectedValue(failure);

    // Act & Assert
    await expect(new BusShuttleFactsRepository().listTermVersions("shuttle.campus")).rejects.toEqual(expect.objectContaining({ name: "BusShuttleFactsReadError", cause: failure }));
    await expect(new BusShuttleFactsRepository().listTermVersions("shuttle.campus")).rejects.toBeInstanceOf(BusShuttleFactsReadError);
  });
});
