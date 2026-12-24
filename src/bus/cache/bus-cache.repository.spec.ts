const mockCreateIndex = jest.fn().mockResolvedValue("ttl_updatedAt");
const mockUpdateOne = jest.fn().mockResolvedValue({ upsertedCount: 1 });
const mockFindOne = jest.fn();
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };

jest.mock("../../infra/logger", () => mockLogger);

jest.mock("../../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: 3_000,
  getClient: jest.fn().mockReturnValue({
    db: jest.fn().mockReturnValue({
      collection: jest.fn().mockReturnValue({
        createIndex: mockCreateIndex,
        updateOne: mockUpdateOne,
        findOne: mockFindOne,
      }),
    }),
  }),
}));

jest.mock("../../infra/config", () => ({
  mongo: {
    dbName: "skkubus_test",
    collections: { busCache: "bus_cache" },
  },
  cache: { enabled: true },
}));

import { hsscBusDoc, jongroArrivalDoc } from "../../../__tests__/helpers/bus/bus-cache-docs";
import type { Clock } from "../../infra/clock";
import { BusCacheRepository } from "./bus-cache.repository";

const NOW = new Date("2026-10-20T01:00:00Z");
const clock: Clock = { now: () => NOW };

let busCache: BusCacheRepository;

beforeEach(() => {
  jest.clearAllMocks();
  busCache = new BusCacheRepository(clock);
});

describe("BusCacheRepository.onModuleInit", () => {
  it("creates TTL index on _updatedAt with 60s expiry", async () => {
    await busCache.onModuleInit();

    expect(mockCreateIndex).toHaveBeenCalledWith(
      { _updatedAt: 1 },
      { expireAfterSeconds: 60, name: "ttl_updatedAt" },
    );
    expect(mockLogger.info).toHaveBeenCalledWith({ event: "bus.cache.indexes.ensured" }, expect.any(String));
  });

  it("warns and carries on when the index cannot be created", async () => {
    mockCreateIndex.mockRejectedValueOnce(new Error("atlas down"));

    await busCache.onModuleInit();

    expect(mockLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ event: "bus.cache.indexes.failed" }), expect.any(String));
  });
});

describe("BusCacheRepository.upsert", () => {
  it("upserts document with data and _updatedAt Date", async () => {
    const payload = [hsscBusDoc()];

    await busCache.upsert("hssc", payload);

    expect(mockUpdateOne).toHaveBeenCalledWith(
      { _id: "hssc" },
      expect.objectContaining({
        $set: expect.objectContaining({
          data: payload,
          _updatedAt: expect.any(Date),
        }),
      }),
      { upsert: true },
    );
  });

  it("uses the provided key as _id", async () => {
    await busCache.upsert("jongro_stations_07", []);

    expect(mockUpdateOne).toHaveBeenCalledWith(
      { _id: "jongro_stations_07" },
      expect.anything(),
      expect.anything(),
    );
  });

  it("stamps _updatedAt with the clock's time", async () => {
    await busCache.upsert("hssc", []);

    expect(mockUpdateOne.mock.calls[0]![1]).toEqual({ $set: { data: [], _updatedAt: NOW } });
  });
});

describe("BusCacheRepository.findValue", () => {
  it("returns doc.data when document exists", async () => {
    const cached = [{ seq: 1 }];
    mockFindOne.mockResolvedValueOnce({
      _id: "hssc",
      data: cached,
      _updatedAt: new Date(),
    });

    const result = await busCache.findValue("hssc");

    expect(result).toEqual(cached);
    expect(mockFindOne).toHaveBeenCalledWith({ _id: "hssc" }, { maxTimeMS: 3_000 });
  });

  it("returns null when document does not exist (TTL expired or first boot)", async () => {
    mockFindOne.mockResolvedValueOnce(null);

    const result = await busCache.findValue("jongro_locations_07");

    expect(result).toBeNull();
  });

  it("fetches from MongoDB on first call and caches the result", async () => {
    const data = [jongroArrivalDoc()];
    mockFindOne.mockResolvedValueOnce({
      _id: "jongro_stations_07",
      data,
      _updatedAt: new Date(),
    });

    const result = await busCache.findValue("jongro_stations_07");

    expect(result).toEqual(data);
    expect(mockFindOne).toHaveBeenCalledTimes(1);
  });

  it("serves from memory on subsequent call within TTL — no MongoDB round-trip", async () => {
    const data = [jongroArrivalDoc({ stationName: "성균관대입구" })];
    mockFindOne.mockResolvedValueOnce({
      _id: "jongro_stations_02",
      data,
      _updatedAt: new Date(),
    });
    await busCache.findValue("jongro_stations_02");
    jest.clearAllMocks();

    const result = await busCache.findValue("jongro_stations_02");

    expect(result).toEqual(data);
    expect(mockFindOne).not.toHaveBeenCalled();
  });

  it("caches null result when MongoDB has no document", async () => {
    mockFindOne.mockResolvedValueOnce(null);
    const first = await busCache.findValue("jongro_locations_08");
    expect(first).toBeNull();
    jest.clearAllMocks();

    const second = await busCache.findValue("jongro_locations_08");

    expect(second).toBeNull();
    expect(mockFindOne).not.toHaveBeenCalled();
  });

  it("re-queries after the in-mem TTL expires", async () => {
    mockFindOne.mockResolvedValue({
      _id: "hssc",
      data: [],
      _updatedAt: new Date(),
    });
    let now = 1_000_000;
    jest.useFakeTimers({ now });

    try {
      await busCache.findValue("hssc");
      expect(mockFindOne).toHaveBeenCalledTimes(1);

      await busCache.findValue("hssc");
      expect(mockFindOne).toHaveBeenCalledTimes(1);

      now += 5001;
      jest.setSystemTime(now);
      await busCache.findValue("hssc");
      expect(mockFindOne).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("BusCacheRepository.findValue under concurrent misses: one bus_cache read per replica, CACHE=off included", () => {
  const config = jest.requireMock("../../infra/config") as { cache: { enabled: boolean } };

  it("reads once for concurrent misses of one key", async () => {
    mockFindOne.mockResolvedValueOnce({ _id: "hssc", data: [hsscBusDoc()], _updatedAt: NOW });

    const reads = await Promise.all([busCache.findValue("hssc"), busCache.findValue("hssc"), busCache.findValue("hssc")]);

    expect(mockFindOne).toHaveBeenCalledTimes(1);
    expect(reads).toEqual([[hsscBusDoc()], [hsscBusDoc()], [hsscBusDoc()]]);
  });

  it("reads once for concurrent misses of one key with CACHE=off", async () => {
    config.cache.enabled = false;
    mockFindOne.mockResolvedValueOnce({ _id: "hssc", data: [hsscBusDoc()], _updatedAt: NOW });

    try {
      await Promise.all([busCache.findValue("hssc"), busCache.findValue("hssc"), busCache.findValue("hssc")]);
      await busCache.findValue("hssc");

      expect(mockFindOne).toHaveBeenCalledTimes(1);
    } finally {
      config.cache.enabled = true;
    }
  });
});

describe("BusCacheRepository.findValue on a missing key", () => {
  const START_MS = Date.parse("2026-10-20T01:00:00Z");
  let nowMs: number;
  let repository: BusCacheRepository;
  const missingWarnings = () => mockLogger.warn.mock.calls.filter(([fields]) => fields.event === "bus.cache.missing");
  const advanceTo = (ms: number) => {
    nowMs = ms;
    jest.setSystemTime(ms);
  };

  beforeEach(() => {
    nowMs = START_MS;
    jest.useFakeTimers({ now: START_MS });
    repository = new BusCacheRepository({ now: () => new Date(nowMs) });
    mockFindOne.mockResolvedValue(null);
  });

  afterEach(() => {
    jest.useRealTimers();
    mockFindOne.mockReset();
  });

  it("warns bus.cache.missing with the key", async () => {
    await repository.findValue("jongro_locations_07");

    expect(missingWarnings()).toEqual([[{ event: "bus.cache.missing", key: "jongro_locations_07", suppressed: 0 }, expect.any(String)]]);
  });

  it("warns once a minute per key, counting the reads it skipped", async () => {
    await repository.findValue("hssc");
    advanceTo(START_MS + 5_001);
    await repository.findValue("hssc");
    advanceTo(START_MS + 59_999);
    await repository.findValue("hssc");

    advanceTo(START_MS + 65_000);
    await repository.findValue("hssc");

    expect(missingWarnings().map(([fields]) => fields.suppressed)).toEqual([0, 2]);
  });

  it("throttles each key on its own", async () => {
    await repository.findValue("hssc");
    await repository.findValue("jongro_stations_07");

    expect(missingWarnings().map(([fields]) => fields.key)).toEqual(["hssc", "jongro_stations_07"]);
  });

  it("does not warn when the key holds an empty list, a poller's answer for no bus", async () => {
    mockFindOne.mockResolvedValue({ _id: "jongro_locations_07", data: [], _updatedAt: NOW });

    const value = await repository.findValue("jongro_locations_07");

    expect(value).toEqual([]);
    expect(missingWarnings()).toEqual([]);
  });

  it("does not warn when the key holds a value", async () => {
    mockFindOne.mockResolvedValue({ _id: "jongro_stations_07", data: [jongroArrivalDoc()], _updatedAt: NOW });

    await repository.findValue("jongro_stations_07");

    expect(missingWarnings()).toEqual([]);
  });
});

describe("BusCacheRepository.findEntry, whose write time tells no bus from a stopped poller", () => {
  it("returns the value with the instant its poller wrote it", async () => {
    const writtenAt = new Date("2026-10-20T00:59:50Z");
    mockFindOne.mockResolvedValueOnce({ _id: "hssc", data: [hsscBusDoc()], _updatedAt: writtenAt });

    const entry = await busCache.findEntry("hssc");

    expect(entry).toEqual({ value: [hsscBusDoc()], updatedAt: writtenAt });
    expect(mockFindOne).toHaveBeenCalledWith({ _id: "hssc" }, { maxTimeMS: 3_000 });
  });

  it("returns null for a missing key", async () => {
    mockFindOne.mockResolvedValueOnce(null);

    expect(await busCache.findEntry("jongro_stations_07")).toBeNull();
  });

  it("shares one read per key with findValue", async () => {
    mockFindOne.mockResolvedValueOnce({ _id: "hssc", data: [], _updatedAt: NOW });

    const [entry, value] = await Promise.all([busCache.findEntry("hssc"), busCache.findValue("hssc")]);

    expect([entry, value]).toEqual([{ value: [], updatedAt: NOW }, []]);
    expect(mockFindOne).toHaveBeenCalledTimes(1);
  });
});

describe("BusCacheRepository.findEntry on a key past the ttl_updatedAt expiry that mongod's sweep has not removed yet", () => {
  const missingWarnings = () => mockLogger.warn.mock.calls.filter(([fields]) => fields.event === "bus.cache.missing");

  it.each([
    ["59 s", 59_000],
    ["60 s", 60_000],
  ])("returns a key written %s before the clock", async (_age, ageMs) => {
    const writtenAt = new Date(NOW.getTime() - ageMs);
    mockFindOne.mockResolvedValueOnce({ _id: "hssc", data: [hsscBusDoc()], _updatedAt: writtenAt });

    const entry = await busCache.findEntry("hssc");

    expect(entry).toEqual({ value: [hsscBusDoc()], updatedAt: writtenAt });
    expect(missingWarnings()).toEqual([]);
  });

  it("reads a key written 60.001 s before the clock as missing, and warns bus.cache.missing", async () => {
    mockFindOne.mockResolvedValueOnce({ _id: "hssc", data: [hsscBusDoc()], _updatedAt: new Date(NOW.getTime() - 60_001) });

    const entry = await busCache.findEntry("hssc");

    expect(entry).toBeNull();
    expect(missingWarnings()).toEqual([[{ event: "bus.cache.missing", key: "hssc", suppressed: 0 }, expect.any(String)]]);
  });
});

describe("BusCacheRepository.findEntry on a read past its time bound", () => {
  const timedOut = Object.assign(new Error("operation exceeded time limit"), { code: 50 });

  it("rejects with the read's error, not null, so a timeout never reads as a missing key", async () => {
    mockFindOne.mockRejectedValueOnce(timedOut);

    await expect(busCache.findEntry("hssc")).rejects.toBe(timedOut);

    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("reads again on the next call instead of keeping the failure", async () => {
    mockFindOne.mockRejectedValueOnce(timedOut);
    mockFindOne.mockResolvedValueOnce({ _id: "hssc", data: [hsscBusDoc()], _updatedAt: NOW });
    await busCache.findEntry("hssc").catch(() => undefined);

    const entry = await busCache.findEntry("hssc");

    expect(entry).toEqual({ value: [hsscBusDoc()], updatedAt: NOW });
  });
});
