/** ADR 0013. */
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

import { fixtureRegistry } from "../../__tests__/helpers/miniapps/registry-fixture";
import { logText } from "../../__tests__/helpers/log-text";
import config from "../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../infra/db";
import { MiniappsRepository } from "./miniapps.repository";
import { checkedRegistry } from "./miniapps.schema";

const REGISTRY = fixtureRegistry();
const NOW = new Date("2026-10-20T03:00:00.000Z");
const LOG_INTERVAL_MS = 60_000;

const repository = new MiniappsRepository();

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  findOne.mockReset();
  openedCollections.length = 0;
  jest.clearAllMocks();
});

describe("MiniappsRepository.findRegistry", () => {
  it("reads one document by _id from the content database's datasets, projecting the revision and data, bounded", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: "miniapps", revision: 3, data: REGISTRY });

    // Act
    await repository.findRegistry();

    // Assert
    expect(openedCollections).toEqual([{ dbName: config.content.dbName, name: config.content.collections.datasets }]);
    expect(findOne).toHaveBeenCalledWith({ _id: "miniapps" }, { projection: { revision: 1, data: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("returns the revision and the registry, parsed by checkedRegistry", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: "miniapps", revision: 3, data: REGISTRY });

    // Act
    const stored = await repository.findRegistry();

    // Assert
    expect(stored).toEqual({ revision: 3, registry: checkedRegistry.parse(REGISTRY) });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("returns null for a missing document, logged at error", async () => {
    // Arrange
    findOne.mockResolvedValue(null);

    // Act
    const stored = await repository.findRegistry();

    // Assert
    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "miniapps.registry.missing", dataset: "miniapps" });
  });

  it("returns null for a registry that fails its schema, logged at error with its revision and issues", async () => {
    // Arrange
    const broken = structuredClone(REGISTRY);
    delete broken.details.inja;
    findOne.mockResolvedValue({ _id: "miniapps", revision: 6, data: broken });

    // Act
    const stored = await repository.findRegistry();

    // Assert
    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "miniapps.registry.invalid", dataset: "miniapps", revision: 6 });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/inja/);
  });

  it("returns null for a document with no revision, logged as invalid", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: "miniapps", data: REGISTRY });

    // Act
    const stored = await repository.findRegistry();

    // Assert
    expect(stored).toBeNull();
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "miniapps.registry.invalid" });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/revision: /);
  });

  it("rejects a failing read as MiniappsRegistryReadError, carrying the driver's error as its cause", async () => {
    // Arrange
    const failure = new Error("server selection timed out");
    findOne.mockRejectedValue(failure);

    // Act & Assert
    await expect(repository.findRegistry()).rejects.toMatchObject({ name: "MiniappsRegistryReadError", cause: failure });
  });

  it("logs a missing document at most once a minute, then with the lines it held back", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const fresh = new MiniappsRepository();
    findOne.mockResolvedValue(null);

    // Act
    for (let read = 0; read < 5; read++) await fresh.findRegistry();
    jest.setSystemTime(NOW.getTime() + LOG_INTERVAL_MS);
    await fresh.findRegistry();

    // Assert
    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "miniapps.registry.missing", suppressed: 0 }),
      expect.objectContaining({ event: "miniapps.registry.missing", suppressed: 4 }),
    ]);
  });

  it("logs an invalid revision at most once a minute, and a new invalid revision at once", async () => {
    // Arrange
    jest.useFakeTimers({ now: NOW });
    const fresh = new MiniappsRepository();
    const broken = structuredClone(REGISTRY);
    delete broken.details.inja;
    findOne.mockResolvedValue({ _id: "miniapps", revision: 6, data: broken });

    // Act
    for (let read = 0; read < 3; read++) await fresh.findRegistry();
    findOne.mockResolvedValue({ _id: "miniapps", revision: 7, data: broken });
    await fresh.findRegistry();

    // Assert
    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "miniapps.registry.invalid", revision: 6, suppressed: 0 }),
      expect.objectContaining({ event: "miniapps.registry.invalid", revision: 7, suppressed: 0 }),
    ]);
  });
});
