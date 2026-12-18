/**
 * BusShuttleFactsRepository's driver call: the read of a subject's newest revision below a number (which
 * FakeBusShuttleFactsRepository follows), projected, sorted and bounded; the parse through the mirror of the vendored
 * schema; a refused revision, answered by its number with no facts and raised as a log line and a Sentry Issue once
 * an hour; and a failed read, wrapped so the service can tell it from a fault.
 */
const findOne = jest.fn();
const mongoCollection = jest.fn(() => ({ findOne }));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);
jest.mock("@sentry/nestjs", () => ({ captureException: jest.fn() }));
jest.mock("../../infra/mongo", () => ({
  ...jest.requireActual("../../infra/mongo"),
  mongoCollection: (...args: unknown[]) => mongoCollection(...(args as [])),
}));

import * as Sentry from "@sentry/nestjs";
import { shuttleRevision } from "../../../__tests__/helpers/bus/shuttle-facts";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { BusShuttleFactsReadError, BusShuttleFactsRevisionRefusedError } from "./bus-shuttle-facts.error";
import { BusShuttleFactsRepository } from "./bus-shuttle-facts.repository";

const PROJECTION = { _id: 0, subject: 1, revision: 1, facts: 1 };
const refusals = () => mockLogger.error.mock.calls.filter(([fields]) => fields?.event === "bus.shuttle_revision.refused").map(([fields]) => fields);

/** The campus revision as the read projects it. */
function projected(revision = 1): Record<string, any> {
  const { subject, facts } = shuttleRevision("shuttle.campus", revision);
  return { subject, revision, facts };
}

beforeEach(() => {
  jest.clearAllMocks();
  findOne.mockResolvedValue(null);
});

describe("BusShuttleFactsRepository.findNewestRevision", () => {
  it("reads the subject's newest revision, projected, sorted and bounded", async () => {
    // Act
    await new BusShuttleFactsRepository().findNewestRevision("shuttle.campus", null);

    // Assert
    expect(mongoCollection).toHaveBeenCalledWith(config.mongo.dbName, "content_revisions");
    expect(findOne).toHaveBeenCalledWith({ subject: "shuttle.campus" }, { projection: PROJECTION, sort: { revision: -1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("reads below a revision when asked to pass over it", async () => {
    // Act
    await new BusShuttleFactsRepository().findNewestRevision("shuttle.campus", 3);

    // Assert
    expect(findOne).toHaveBeenCalledWith({ subject: "shuttle.campus", revision: { $lt: 3 } }, { projection: PROJECTION, sort: { revision: -1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("answers null when the subject has no revision", async () => {
    // Act & Assert
    await expect(new BusShuttleFactsRepository().findNewestRevision("shuttle.campus", null)).resolves.toBeNull();
  });

  it("answers the revision's number and facts, parsed", async () => {
    // Arrange
    const stored = projected(2);
    findOne.mockResolvedValue(stored);

    // Act
    const revision = await new BusShuttleFactsRepository().findNewestRevision("shuttle.campus", null);

    // Assert
    expect(revision).toEqual({ revision: 2, facts: stored.facts });
  });

  it("answers a refused revision by its number with no facts, logging and raising it once an hour", async () => {
    // Arrange
    const stored = projected(2);
    stored.facts.periods[0].timetables[0].patterns[0].runs[0].time = "25:00";
    findOne.mockResolvedValue(stored);
    const repository = new BusShuttleFactsRepository();

    // Act
    const first = await repository.findNewestRevision("shuttle.campus", null);
    await repository.findNewestRevision("shuttle.campus", null);

    // Assert
    expect(first).toEqual({ revision: 2, facts: null });
    expect(refusals()).toEqual([
      expect.objectContaining({ subject: "shuttle.campus", revision: 2, issues: [expect.stringContaining("facts.periods.0.timetables.0.patterns.0.runs.0.time")] }),
    ]);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(jest.mocked(Sentry.captureException).mock.calls[0]![0]).toBeInstanceOf(BusShuttleFactsRevisionRefusedError);
  });

  it("answers a refused revision with no integer revision as one it cannot pass over", async () => {
    // Arrange
    findOne.mockResolvedValue({ ...projected(), revision: "2" });

    // Act & Assert
    await expect(new BusShuttleFactsRepository().findNewestRevision("shuttle.campus", null)).resolves.toEqual({ revision: null, facts: null });
  });

  it("wraps a failed read so the caller can tell it from a fault", async () => {
    // Arrange
    const failure = new Error("server selection timed out");
    findOne.mockRejectedValue(failure);

    // Act & Assert
    await expect(new BusShuttleFactsRepository().findNewestRevision("shuttle.campus", null)).rejects.toEqual(expect.objectContaining({ name: "BusShuttleFactsReadError", cause: failure }));
    await expect(new BusShuttleFactsRepository().findNewestRevision("shuttle.campus", null)).rejects.toBeInstanceOf(BusShuttleFactsReadError);
  });
});
