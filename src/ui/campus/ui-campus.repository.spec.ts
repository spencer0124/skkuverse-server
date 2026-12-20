// docs/decisions/0013-runtime-data-in-mongodb.md (D6)

import fs from "fs";
import path from "path";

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

import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { logText } from "../../../__tests__/helpers/log-text";
import { UiCampusRepository } from "./ui-campus.repository";

const DATASET_FIXTURE = path.join(__dirname, "../../../__tests__/nest/ui/fixtures/campus-banners.dataset.json");
const BANNERS = JSON.parse(fs.readFileSync(DATASET_FIXTURE, "utf8")) as Record<string, unknown>;
delete BANNERS._about;

const repository = new UiCampusRepository();
const NOW = new Date("2026-10-19T03:00:00.000Z");
const LOG_INTERVAL_MS = 60_000;

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  findOne.mockReset();
  openedCollections.length = 0;
  jest.clearAllMocks();
});

describe("UiCampusRepository.findCampusBanners", () => {
  it("reads one document by _id from the content database's datasets, projecting the revision and data, bounded", async () => {
    findOne.mockResolvedValue({ _id: "campus-banners", revision: 4, data: BANNERS });

    await repository.findCampusBanners();

    expect(openedCollections).toEqual([{ dbName: config.content.dbName, name: config.content.collections.datasets }]);
    expect(findOne).toHaveBeenCalledWith({ _id: "campus-banners" }, { projection: { revision: 1, data: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("returns the revision and the parsed banners", async () => {
    findOne.mockResolvedValue({ _id: "campus-banners", revision: 4, data: BANNERS });

    const stored = await repository.findCampusBanners();

    expect(stored).toEqual({ revision: 4, banners: BANNERS });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("returns null for a missing document, logged at error", async () => {
    findOne.mockResolvedValue(null);

    const stored = await repository.findCampusBanners();

    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "ui.campus_banners.missing" });
  });

  it("returns null for a document that fails the schema, logged at error with its revision and issues", async () => {
    findOne.mockResolvedValue({ _id: "campus-banners", revision: 6, data: { ...BANNERS, extra: 1 } });

    const stored = await repository.findCampusBanners();

    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "ui.campus_banners.invalid", revision: 6 });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/data: .*extra/);
  });

  it("returns null for a document with no revision, logged as invalid", async () => {
    findOne.mockResolvedValue({ _id: "campus-banners", data: BANNERS });

    const stored = await repository.findCampusBanners();

    expect(stored).toBeNull();
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "ui.campus_banners.invalid" });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/revision: /);
  });

  it("lets a failing read reject, so the loader keeps its last good banners", async () => {
    findOne.mockRejectedValue(new Error("server selection timed out"));

    await expect(repository.findCampusBanners()).rejects.toThrow("server selection timed out");
  });

  it("rejects a failing read as UiCampusBannersReadError, carrying the driver's error as its cause", async () => {
    const failure = new Error("server selection timed out");
    findOne.mockRejectedValue(failure);

    await expect(repository.findCampusBanners()).rejects.toMatchObject({ name: "UiCampusBannersReadError", cause: failure });
  });

  it("logs a missing document at most once a minute, then with the lines it held back", async () => {
    jest.useFakeTimers({ now: NOW });
    const fresh = new UiCampusRepository();
    findOne.mockResolvedValue(null);

    for (let read = 0; read < 5; read++) await fresh.findCampusBanners();
    jest.setSystemTime(NOW.getTime() + LOG_INTERVAL_MS);
    await fresh.findCampusBanners();

    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "ui.campus_banners.missing", suppressed: 0 }),
      expect.objectContaining({ event: "ui.campus_banners.missing", suppressed: 4 }),
    ]);
  });

  it("logs an invalid revision at most once a minute, and a new invalid revision at once", async () => {
    jest.useFakeTimers({ now: NOW });
    const fresh = new UiCampusRepository();
    findOne.mockResolvedValue({ _id: "campus-banners", revision: 6, data: { ...BANNERS, extra: 1 } });

    for (let read = 0; read < 3; read++) await fresh.findCampusBanners();
    findOne.mockResolvedValue({ _id: "campus-banners", revision: 7, data: { ...BANNERS, extra: 1 } });
    await fresh.findCampusBanners();

    expect(mockLogger.error.mock.calls.map(([fields]) => fields)).toEqual([
      expect.objectContaining({ event: "ui.campus_banners.invalid", revision: 6, suppressed: 0 }),
      expect.objectContaining({ event: "ui.campus_banners.invalid", revision: 7, suppressed: 0 }),
    ]);
  });
});
