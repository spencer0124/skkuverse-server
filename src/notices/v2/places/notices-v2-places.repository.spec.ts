/**
 * NoticesV2PlacesRepository: every notice the day map can show, which the crawler writes. What it guards: one `find` of
 * the notices not soft-deleted, posted on or after the service start date, that store a place id on an item or a part in
 * `places` or the single `place` before it, with only the fields the map names a notice by and the stored schedule,
 * within the hot-read bound, which FakeNoticesV2PlacesRepository follows; the read runs at most once every five minutes
 * and serves its last rows for an hour when a reload fails; a document that does not parse is left out and logged by its
 * id, a set of them once an hour.
 */
const toArray = jest.fn();
const find = jest.fn(() => ({ toArray }));
const mongoCollection = jest.fn(() => ({ find }));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../../infra/logger", () => mockLogger);
jest.mock("../../../infra/mongo", () => ({
  ...jest.requireActual("../../../infra/mongo"),
  mongoCollection: (...args: unknown[]) => mongoCollection(...(args as [])),
}));

import { ObjectId } from "mongodb";
import { logText } from "../../../../__tests__/helpers/log-text";
import config from "../../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../../infra/db";
import { NoticesV2PlacesRepository } from "./notices-v2-places.repository";

const NOW = new Date("2026-11-30T16:30:00Z");
const FIVE_MINUTES_MS = 5 * 60_000;
const HOUR_MS = 60 * 60_000;
const ROW = { _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1"), sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: "경력개발팀", dupOf: null, schedule: { version: "schedule-2", items: [] } };

let repository: NoticesV2PlacesRepository;

beforeEach(() => {
  jest.clearAllMocks();
  // The cached loader reads Date.now; only the clock is faked, never the promise queue.
  jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "queueMicrotask", "setImmediate"] });
  toArray.mockResolvedValue([ROW]);
  repository = new NoticesV2PlacesRepository();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("NoticesV2PlacesRepository.listPlacedNotices", () => {
  it("reads every placed notice in one find, with only the fields the map uses, within the hot-read bound", async () => {
    // Act
    const rows = await repository.listPlacedNotices();

    // Assert
    expect(rows).toEqual([ROW]);
    expect(mongoCollection).toHaveBeenCalledWith(config.notices.dbName, "notices");
    expect(find.mock.calls[0]).toEqual([
      {
        isDeleted: { $ne: true },
        date: { $gte: config.notices.serviceStartDate },
        $or: [
          { "schedule.items.places.id": { $exists: true } },
          { "schedule.items.place.id": { $exists: true } },
          { "schedule.items.parts.places.id": { $exists: true } },
          { "schedule.items.parts.place.id": { $exists: true } },
        ],
      },
      { projection: { _id: 1, sourceId: 1, articleNo: 1, title: 1, department: 1, dupOf: 1, schedule: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS },
    ]);
  });

  it("reads once every five minutes, and hands back the same rows in between", async () => {
    // Arrange
    const first = await repository.listPlacedNotices();
    jest.advanceTimersByTime(FIVE_MINUTES_MS - 1);
    const within = await repository.listPlacedNotices();

    // Act
    jest.advanceTimersByTime(1);
    await repository.listPlacedNotices();

    // Assert
    expect(within).toBe(first);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("serves the last rows when a reload fails within the hour, and rejects a first read that fails", async () => {
    // Arrange
    await repository.listPlacedNotices();
    jest.advanceTimersByTime(FIVE_MINUTES_MS);
    toArray.mockRejectedValue(new Error("cluster unreachable"));

    // Act & Assert
    await expect(repository.listPlacedNotices()).resolves.toEqual([ROW]);
    await expect(new NoticesV2PlacesRepository().listPlacedNotices()).rejects.toThrow("cluster unreachable");
  });

  it("leaves out and logs a document that does not parse, by its id, once an hour for the same set", async () => {
    // Arrange
    const untitled = { ...ROW, _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e2"), title: undefined };
    toArray.mockResolvedValue([ROW, untitled]);

    // Act
    const rows = await repository.listPlacedNotices();
    jest.advanceTimersByTime(FIVE_MINUTES_MS);
    await repository.listPlacedNotices();
    // The reload past the TTL runs behind the stale answer; let it finish before the clock moves on.
    await new Promise(setImmediate);
    jest.advanceTimersByTime(HOUR_MS);
    await repository.listPlacedNotices();
    await new Promise(setImmediate);

    // Assert
    expect(rows).toEqual([ROW]);
    expect(find).toHaveBeenCalledTimes(3);
    expect(mockLogger.warn).toHaveBeenCalledTimes(2);
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("notices.places.invalid");
    expect(mockLogger.warn.mock.calls[0]![0]).toMatchObject({ count: 1, invalid: ["66a1b2c3d4e5f6a7b8c9d0e2: title"] });
    expect(mockLogger.warn.mock.calls[1]![0]).toMatchObject({ suppressed: 1 });
  });
});
