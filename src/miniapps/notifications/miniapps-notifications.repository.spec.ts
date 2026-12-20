const toArray = jest.fn().mockResolvedValue([]);
const limit = jest.fn(() => ({ toArray }));
const sort = jest.fn(() => ({ limit }));
const find = jest.fn(() => ({ sort }));
const findOne = jest.fn().mockResolvedValue(null);
const insertOne = jest.fn().mockResolvedValue({});
const updateOne = jest.fn().mockResolvedValue({});
const createIndex = jest.fn().mockResolvedValue("ok");
const mongoCollection = jest.fn(() => ({ find, findOne, insertOne, updateOne, createIndex }));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);
jest.mock("../../infra/mongo", () => ({
  ...jest.requireActual("../../infra/mongo"),
  mongoCollection: (...args: unknown[]) => mongoCollection(...(args as [])),
}));

import { MongoServerError } from "mongodb";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import type { SentNotificationDoc } from "../miniapps.document";
import { MiniappsNotificationsRepository } from "./miniapps-notifications.repository";

beforeEach(() => {
  jest.clearAllMocks();
});

describe("MiniappsNotificationsRepository.listSentNotifications", () => {
  it("reads one mini app's rows newest first, bounded, up to the limit", async () => {
    // Act
    await new MiniappsNotificationsRepository().listSentNotifications("eskara-2026", 50);

    // Assert
    expect(mongoCollection).toHaveBeenCalledWith(config.miniapps.dbName, "sent_notifications");
    expect(find).toHaveBeenCalledWith({ miniAppId: "eskara-2026" }, { maxTimeMS: HOT_READ_MAX_TIME_MS });
    expect(sort).toHaveBeenCalledWith({ sentAt: -1 });
    expect(limit).toHaveBeenCalledWith(50);
  });
});

describe("MiniappsNotificationsRepository writes", () => {
  it("records a delivery as $set of delivery on that row", async () => {
    // Act
    await new MiniappsNotificationsRepository().recordDelivery("n1", { sent: 1, failed: 0, cleanedUp: 0 });

    // Assert
    expect(updateOne).toHaveBeenCalledWith({ _id: "n1" }, { $set: { delivery: { sent: 1, failed: 0, cleanedUp: 0 } } });
  });

  it("records a failure as $set of deliveryError on that row", async () => {
    // Act
    await new MiniappsNotificationsRepository().recordDeliveryFailure("n1", { outcome: "unknown", error: "x" });

    // Assert
    expect(updateOne).toHaveBeenCalledWith({ _id: "n1" }, { $set: { deliveryError: { outcome: "unknown", error: "x" } } });
  });
});

describe("MiniappsNotificationsRepository.claimSentNotification", () => {
  const doc = { _id: "n1", miniAppId: "a", idempotencyKey: "retry-1" } as SentNotificationDoc;

  it("inserts the row as given and answers true", async () => {
    // Act
    const claimed = await new MiniappsNotificationsRepository().claimSentNotification(doc);

    // Assert
    expect(insertOne).toHaveBeenCalledWith(doc);
    expect(claimed).toBe(true);
  });

  it("answers false when the unique index already holds the key", async () => {
    // Arrange
    insertOne.mockRejectedValueOnce(new MongoServerError({ code: 11000, errmsg: "E11000 duplicate key error" }));

    // Act
    const claimed = await new MiniappsNotificationsRepository().claimSentNotification(doc);

    // Assert
    expect(claimed).toBe(false);
  });

  it("rethrows any other write error", async () => {
    // Arrange
    insertOne.mockRejectedValueOnce(new MongoServerError({ code: 121, errmsg: "Document failed validation" }));

    // Act
    const claiming = new MiniappsNotificationsRepository().claimSentNotification(doc);

    // Assert
    await expect(claiming).rejects.toThrow("Document failed validation");
  });
});

describe("MiniappsNotificationsRepository.findSentNotificationByIdempotencyKey", () => {
  it("reads the one row of that mini app with that key", async () => {
    // Arrange
    const stored = { _id: "n1", miniAppId: "a", idempotencyKey: "retry-1" };
    findOne.mockResolvedValueOnce(stored);

    // Act
    const found = await new MiniappsNotificationsRepository().findSentNotificationByIdempotencyKey("a", "retry-1");

    // Assert
    expect(findOne).toHaveBeenCalledWith(
      { miniAppId: "a", idempotencyKey: { $eq: "retry-1", $type: "string" } },
      { maxTimeMS: HOT_READ_MAX_TIME_MS },
    );
    expect(found).toBe(stored);
  });
});

describe("MiniappsNotificationsRepository.onModuleInit", () => {
  it("creates the index the feed read uses", async () => {
    // Act
    await new MiniappsNotificationsRepository().onModuleInit();

    // Assert
    expect(createIndex).toHaveBeenCalledWith({ miniAppId: 1, sentAt: -1 });
  });

  it("creates the unique index on a key within one mini app, over keyed rows only", async () => {
    // Act
    await new MiniappsNotificationsRepository().onModuleInit();

    // Assert
    expect(createIndex).toHaveBeenCalledWith(
      { miniAppId: 1, idempotencyKey: 1 },
      { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } }, name: "miniAppId_idempotencyKey_unique" },
    );
  });

});

describe("MiniappsNotificationsRepository.onModuleInit when the index setup fails", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    createIndex.mockResolvedValue("ok");
  });

  it("tries three times and logs the failure at error, carrying on with the boot", async () => {
    // Arrange
    createIndex.mockRejectedValue(new Error("atlas down"));

    // Act
    const booted = new MiniappsNotificationsRepository().onModuleInit();
    await jest.advanceTimersByTimeAsync(3_000);
    await booted;

    // Assert
    expect(mockLogger.error).toHaveBeenCalledWith(expect.objectContaining({ event: "miniapps.indexes.failed", attempts: 3 }), expect.any(String));
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("ensures the indexes when a retry succeeds, logging no failure", async () => {
    // Arrange
    createIndex.mockRejectedValueOnce(new Error("atlas down"));

    // Act
    const booted = new MiniappsNotificationsRepository().onModuleInit();
    await jest.advanceTimersByTimeAsync(1_000);
    await booted;

    // Assert
    expect(mockLogger.info).toHaveBeenCalledWith(expect.objectContaining({ event: "miniapps.indexes.ensured" }), expect.any(String));
    expect(mockLogger.error).not.toHaveBeenCalled();
  });
});
