/**
 * NoticesListRepository's driver calls: the list scan's filter, projection, sort, index hint and size, the read of
 * the served rows, and the lookup of a scanned batch's other copies (all of which FakeNoticesListRepository follows),
 * and the boot indexes the hints name. These pin the query objects; what they match against real documents is
 * notices-characterization.routes.test.ts over a real mongod.
 */
const toArray = jest.fn().mockResolvedValue([]);
const limit = jest.fn(() => ({ toArray }));
const hint = jest.fn(() => ({ limit, toArray }));
const sort = jest.fn(() => ({ hint, toArray }));
const find = jest.fn((..._args: unknown[]) => ({ sort, hint, toArray }));
const createIndex = jest.fn((..._args: unknown[]) => Promise.resolve("ok"));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);

jest.mock("../../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../../infra/db").HOT_READ_MAX_TIME_MS,
  getClient: () => ({ db: () => ({ collection: () => ({ find, createIndex }) }) }),
}));

import { ObjectId } from "mongodb";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { FORCE_INDEX, LIST_PROJECTION, SCAN_PROJECTION } from "./notices-list.query";
import { NoticesListRepository } from "./notices-list.repository";

const START = "2026-03-09";

beforeEach(() => {
  jest.clearAllMocks();
});

describe("NoticesListRepository.listScannedRows, the read's scope", () => {
  it("reads one source's undeleted notices from the start date, newest first, hinted, `size` rows", async () => {
    // Act
    await new NoticesListRepository().listScannedRows("skku-notice02", { limit: 20, cursor: null }, 105);

    // Assert
    expect(find.mock.calls[0]).toEqual([
      { sourceId: "skku-notice02", isDeleted: { $ne: true }, $and: [{ date: { $gte: START } }] },
      { projection: SCAN_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS, batchSize: 105 },
    ]);
    expect(sort).toHaveBeenCalledWith({ date: -1, _id: -1 });
    expect(hint).toHaveBeenCalledWith({ sourceId: 1, date: -1, _id: -1 });
    expect(limit).toHaveBeenCalledWith(105);
  });

  it("reads several sources with $in, and adds the type, the cursor and an escaped case-insensitive search", async () => {
    // Arrange
    const cursor = { d: "2026-04-01", i: "66a1b2c3d4e5f6a7b8c9d0e1" };

    // Act
    await new NoticesListRepository().listScannedRows(["a", "b"], { limit: 5, type: "event", cursor, q: "a.b" }, 30);

    // Assert
    expect(find.mock.calls[0]?.[0]).toEqual({
      sourceId: { $in: ["a", "b"] },
      isDeleted: { $ne: true },
      $and: [
        { date: { $gte: START } },
        { summaryType: "event" },
        { $or: [{ date: { $lt: "2026-04-01" } }, { date: "2026-04-01", _id: { $lt: new ObjectId(cursor.i) } }] },
        {
          $or: [
            { title: { $regex: "a\\.b", $options: "i" } },
            { "brief.bullets.text": { $regex: "a\\.b", $options: "i" } },
          ],
        },
      ],
    });
    expect(limit).toHaveBeenCalledWith(30);
  });

  it("projects no body field and never the crawler's bookkeeping", () => {
    // Assert
    expect(Object.keys(LIST_PROJECTION)).not.toEqual(expect.arrayContaining(["cleanMarkdown"]));
    expect(Object.keys(LIST_PROJECTION).filter((key) => ["content", "cleanHtml", "contentText", "editHistory", "isDeleted"].includes(key))).toEqual([]);
  });
});

describe("NoticesListRepository.listNoticesByIds projection", () => {
  it("loads the stored summary fields and none of the crawler's later stages: no facts, no first-seen instant", async () => {
    // Act
    await new NoticesListRepository().listNoticesByIds([new ObjectId("66a1b2c3d4e5f6a7b8c9d001")]);

    // Assert
    const options = find.mock.calls[0]?.[1] as { projection: Record<string, number> };
    expect(options.projection).toMatchObject({ summaryOneLiner: 1, summaryType: 1, summaryAt: 1, date: 1 });
    expect(Object.keys(options.projection).filter((key) => ["facts", "factsHistory", "factsAt", "factsGate", "groupId", "firstSeenAt"].includes(key))).toEqual([]);
  });
});

describe("NoticesListRepository.listNoticesByIds list title projection", () => {
  it("loads the stored list title's text and version, and none of its segments, reason or run", async () => {
    // Act
    await new NoticesListRepository().listNoticesByIds([new ObjectId("66a1b2c3d4e5f6a7b8c9d001")]);

    // Assert
    const options = find.mock.calls[0]?.[1] as { projection: Record<string, unknown> };
    expect(options.projection.listTitle).toEqual({ text: 1, version: 1 });
  });
});

describe("NoticesListRepository.listScannedRows", () => {
  it("reads the list's filter, sort and hint for `size` rows in one batch, with only the fields that order a row, key its cluster and fill the cursor", async () => {
    // Arrange
    const cursor = { d: "2026-04-01", i: "66a1b2c3d4e5f6a7b8c9d0e1" };

    // Act
    await new NoticesListRepository().listScannedRows(["a", "b"], { limit: 5, cursor }, 30);

    // Assert
    expect(find.mock.calls[0]).toEqual([
      {
        sourceId: { $in: ["a", "b"] },
        isDeleted: { $ne: true },
        $and: [{ date: { $gte: START } }, { $or: [{ date: { $lt: "2026-04-01" } }, { date: "2026-04-01", _id: { $lt: new ObjectId(cursor.i) } }] }],
      },
      { projection: { _id: 1, dupOf: 1, date: 1, crawledAt: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS, batchSize: 30 },
    ]);
    expect(sort).toHaveBeenCalledWith({ date: -1, _id: -1 });
    expect(hint).toHaveBeenCalledWith({ sourceId: 1, date: -1, _id: -1 });
    expect(limit).toHaveBeenCalledWith(30);
  });
});

describe("NoticesListRepository.listNoticesByIds", () => {
  it("reads the given notices with the list's projection and asks Mongo for no order, which the caller sets", async () => {
    // Arrange
    const ids = [new ObjectId("66a1b2c3d4e5f6a7b8c9d002"), new ObjectId("66a1b2c3d4e5f6a7b8c9d001")];

    // Act
    await new NoticesListRepository().listNoticesByIds(ids);

    // Assert
    expect(find.mock.calls[0]).toEqual([{ _id: { $in: ids } }, { projection: LIST_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS }]);
    // WHY: no index serves a sort on an `_id` read, so Mongo would sort whole documents in memory and fail past 32 MB.
    expect(sort).not.toHaveBeenCalled();
    expect(hint).not.toHaveBeenCalled();
    expect(limit).not.toHaveBeenCalled();
  });
});

describe("NoticesListRepository.listClusterMembers", () => {
  it("reads the copies of the batch's undecided clusters in the read's scope at or before the cursor, hinted to the cluster index", async () => {
    // Arrange
    const cursor = { d: "2026-04-01", i: "66a1b2c3d4e5f6a7b8c9d0e1" };
    const key = "66a1b2c3d4e5f6a7b8c9d001";

    // Act
    await new NoticesListRepository().listClusterMembers(["a", "b"], { limit: 5, type: "event", cursor, q: "x" }, { keys: [key], cursor });

    // Assert
    expect(find.mock.calls[0]).toEqual([
      {
        sourceId: { $in: ["a", "b"] },
        isDeleted: { $ne: true },
        $and: [
          { date: { $gte: START } },
          { summaryType: "event" },
          {
            $or: [
              { title: { $regex: "x", $options: "i" } },
              { "brief.bullets.text": { $regex: "x", $options: "i" } },
            ],
          },
          { $or: [{ date: { $gt: "2026-04-01" } }, { date: "2026-04-01", _id: { $gte: new ObjectId(cursor.i) } }] },
        ],
        dupOf: { $in: [new ObjectId(key)] },
      },
      { projection: { _id: 1, dupOf: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS },
    ]);
    expect(hint).toHaveBeenCalledWith({ dupOf: 1, sourceId: 1, _id: 1 });
    expect(sort).not.toHaveBeenCalled();
    expect(limit).not.toHaveBeenCalled();
  });
});

describe("NoticesListRepository.onModuleInit", () => {
  it("creates the index the list read hints", async () => {
    // Act
    await new NoticesListRepository().onModuleInit();

    // Assert
    expect(createIndex).toHaveBeenCalledWith(FORCE_INDEX);
    expect(mockLogger.info).toHaveBeenCalledWith({ event: "notices.indexes.ensured" }, "Indexes ensured");
  });
});

describe("NoticesListRepository.onModuleInit, the cluster index", () => {
  it("ensures the index on (dupOf, sourceId, _id) that finds a cluster's other copies in the read's sources", async () => {
    // Act
    await new NoticesListRepository().onModuleInit();

    // Assert
    expect(createIndex).toHaveBeenCalledWith({ dupOf: 1, sourceId: 1, _id: 1 });
    // toHaveBeenCalledWith ignores key order, and `dupOf` anywhere but first would make the lookup scan every notice.
    const clusterIndexKey = createIndex.mock.calls.find(([key]) => Object.hasOwn(key as object, "dupOf"))![0];
    expect(Object.keys(clusterIndexKey as object)).toEqual(["dupOf", "sourceId", "_id"]);
  });
});
