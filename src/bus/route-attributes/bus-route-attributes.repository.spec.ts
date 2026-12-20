/** docs/decisions/0013-runtime-data-in-mongodb.md */
const findOne = jest.fn();
const openedCollections: Array<{ dbName: string; name: string }> = [];

jest.mock("../../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../../infra/db").HOT_READ_MAX_TIME_MS,
  getClient: jest.fn(() => ({
    db: (dbName: string) => ({
      collection: (name: string) => {
        openedCollections.push({ dbName, name });
        return { findOne };
      },
    }),
  })),
}));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);

import { routeAttributesFixture } from "../../../__tests__/helpers/bus/route-attributes";
import { logText } from "../../../__tests__/helpers/log-text";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { BusRouteAttributesRepository } from "./bus-route-attributes.repository";

const NOW = new Date("2026-10-20T03:00:00.000Z");
const LOG_INTERVAL_MS = 60_000;

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  findOne.mockReset();
  openedCollections.length = 0;
  jest.clearAllMocks();
});

describe("BusRouteAttributesRepository.findAttributes", () => {
  it("reads one document by _id from the content database's datasets, projecting the revision and data, bounded", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: "jongro-route-attributes", revision: 2, data: routeAttributesFixture() });

    // Act
    await new BusRouteAttributesRepository().findAttributes();

    // Assert
    expect(openedCollections).toEqual([{ dbName: config.content.dbName, name: config.content.collections.datasets }]);
    expect(findOne).toHaveBeenCalledWith({ _id: "jongro-route-attributes" }, { projection: { revision: 1, data: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("returns the revision and the parsed attributes", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: "jongro-route-attributes", revision: 2, data: routeAttributesFixture() });

    // Act
    const stored = await new BusRouteAttributesRepository().findAttributes();

    // Assert
    expect(stored).toEqual({ revision: 2, data: routeAttributesFixture() });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("returns null for a missing document, logged at error as bus.route_attributes.missing", async () => {
    // Arrange
    findOne.mockResolvedValue(null);

    // Act
    const stored = await new BusRouteAttributesRepository().findAttributes();

    // Assert
    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "bus.route_attributes.missing", dataset: "jongro-route-attributes" });
  });

  it("returns null for a document that fails the schema, logged at error as bus.route_attributes.invalid with its revision and issues", async () => {
    // Arrange
    const data = routeAttributesFixture() as unknown as { routes: Record<string, { seatCount: number }> };
    data.routes.jongro07!.seatCount = 0;
    findOne.mockResolvedValue({ _id: "jongro-route-attributes", revision: 5, data });

    // Act
    const stored = await new BusRouteAttributesRepository().findAttributes();

    // Assert
    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "bus.route_attributes.invalid", dataset: "jongro-route-attributes", revision: 5 });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/data\.routes\.jongro07\.seatCount: required positive integer/);
  });

  it("returns null for a document with no revision, logged as invalid", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: "jongro-route-attributes", data: routeAttributesFixture() });

    // Act
    const stored = await new BusRouteAttributesRepository().findAttributes();

    // Assert
    expect(stored).toBeNull();
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "bus.route_attributes.invalid" });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/revision: /);
  });

  it("rejects a failing read as BusRouteAttributesReadError, carrying the driver's error as its cause", async () => {
    // Arrange
    const failure = new Error("server selection timed out");
    findOne.mockRejectedValue(failure);

    // Act & Assert
    await expect(new BusRouteAttributesRepository().findAttributes()).rejects.toMatchObject({ name: "BusRouteAttributesReadError", cause: failure });
  });

  it("logs a missing document at most once a minute, then with the lines it held back", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const fresh = new BusRouteAttributesRepository();
    findOne.mockResolvedValue(null);

    // Act
    for (let read = 0; read < 5; read++) await fresh.findAttributes();
    jest.setSystemTime(NOW.getTime() + LOG_INTERVAL_MS);
    await fresh.findAttributes();

    // Assert
    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "bus.route_attributes.missing", suppressed: 0 }),
      expect.objectContaining({ event: "bus.route_attributes.missing", suppressed: 4 }),
    ]);
  });

  it("logs an invalid revision at most once a minute, and a new invalid revision at once", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const fresh = new BusRouteAttributesRepository();
    findOne.mockResolvedValue({ _id: "jongro-route-attributes", revision: 6, data: { routes: { jongro07: {} } } });

    // Act
    for (let read = 0; read < 3; read++) await fresh.findAttributes();
    findOne.mockResolvedValue({ _id: "jongro-route-attributes", revision: 7, data: { routes: { jongro07: {} } } });
    await fresh.findAttributes();

    // Assert
    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "bus.route_attributes.invalid", revision: 6, suppressed: 0 }),
      expect.objectContaining({ event: "bus.route_attributes.invalid", revision: 7, suppressed: 0 }),
    ]);
  });
});
