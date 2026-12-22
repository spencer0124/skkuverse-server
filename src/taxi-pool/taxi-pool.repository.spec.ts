const findOne = jest.fn();
const openedCollections: Array<{ dbName: string; name: string }> = [];

jest.mock("../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../infra/db").HOT_READ_MAX_TIME_MS,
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
jest.mock("../infra/logger", () => mockLogger);

import { placesDataset } from "../../__tests__/helpers/taxi-pool/places-fixture";
import { logText } from "../../__tests__/helpers/log-text";
import config from "../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../infra/db";
import { TaxiPoolRepository } from "./taxi-pool.repository";

const NOW = new Date("2026-12-22T03:00:00.000Z");
const LOG_INTERVAL_MS = 60_000;

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  findOne.mockReset();
  openedCollections.length = 0;
  jest.clearAllMocks();
});

describe("TaxiPoolRepository.findPlaces", () => {
  it("reads one document by _id from the content database's datasets, projecting the revision and data, bounded", async () => {
    findOne.mockResolvedValue({ _id: "taxi-pool-places", revision: 2, data: placesDataset() });

    await new TaxiPoolRepository().findPlaces();

    expect(openedCollections).toEqual([{ dbName: config.content.dbName, name: config.content.collections.datasets }]);
    expect(findOne).toHaveBeenCalledWith({ _id: "taxi-pool-places" }, { projection: { revision: 1, data: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("returns the revision and the parsed places", async () => {
    findOne.mockResolvedValue({ _id: "taxi-pool-places", revision: 2, data: placesDataset() });

    const stored = await new TaxiPoolRepository().findPlaces();

    expect(stored).toEqual({ revision: 2, data: placesDataset() });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("returns null for a missing document, logged at error as taxi_pool.places.missing", async () => {
    findOne.mockResolvedValue(null);

    const stored = await new TaxiPoolRepository().findPlaces();

    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "taxi_pool.places.missing", dataset: "taxi-pool-places" });
  });

  it("returns null for a document that fails the schema, logged at error with its revision and issues", async () => {
    const data = placesDataset();
    data.places[0]!.group = "seoul";
    findOne.mockResolvedValue({ _id: "taxi-pool-places", revision: 5, data });

    const stored = await new TaxiPoolRepository().findPlaces();

    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "taxi_pool.places.invalid", dataset: "taxi-pool-places", revision: 5 });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/data\.places\.0\.group: /);
  });

  it("rejects a failing read as TaxiPoolPlacesReadError, carrying the driver's error as its cause", async () => {
    const failure = new Error("server selection timed out");
    findOne.mockRejectedValue(failure);

    await expect(new TaxiPoolRepository().findPlaces()).rejects.toMatchObject({ name: "TaxiPoolPlacesReadError", cause: failure });
  });

  it("logs a missing document at most once a minute, then with the lines it held back", async () => {
    jest.useFakeTimers({ now: NOW });
    const fresh = new TaxiPoolRepository();
    findOne.mockResolvedValue(null);

    for (let read = 0; read < 5; read++) await fresh.findPlaces();
    jest.setSystemTime(NOW.getTime() + LOG_INTERVAL_MS);
    await fresh.findPlaces();

    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "taxi_pool.places.missing", suppressed: 0 }),
      expect.objectContaining({ event: "taxi_pool.places.missing", suppressed: 4 }),
    ]);
  });

  it("logs an invalid revision at most once a minute, and a new invalid revision at once", async () => {
    jest.useFakeTimers({ now: NOW });
    const fresh = new TaxiPoolRepository();
    findOne.mockResolvedValue({ _id: "taxi-pool-places", revision: 6, data: { places: [{}] } });

    for (let read = 0; read < 3; read++) await fresh.findPlaces();
    findOne.mockResolvedValue({ _id: "taxi-pool-places", revision: 7, data: { places: [{}] } });
    await fresh.findPlaces();

    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "taxi_pool.places.invalid", revision: 6, suppressed: 0 }),
      expect.objectContaining({ event: "taxi_pool.places.invalid", revision: 7, suppressed: 0 }),
    ]);
  });
});
