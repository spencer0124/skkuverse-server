import fs from "fs";
import path from "path";

const toArray = jest.fn();
const find = jest.fn(() => ({ toArray }));
const findOne = jest.fn();
const mongoCollection = jest.fn(() => ({ find, findOne }));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../infra/logger", () => mockLogger);
jest.mock("../infra/mongo", () => ({
  ...jest.requireActual("../infra/mongo"),
  mongoCollection: (...args: unknown[]) => mongoCollection(...(args as [])),
}));

import config from "../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../infra/db";
import { logText } from "../../__tests__/helpers/log-text";
import { CalendarRepository } from "./calendar.repository";

const REST_DAYS_FIXTURE = path.join(__dirname, "../../__tests__/nest/calendar/fixtures/skku-rest-days.dataset.json");
const REST_DAYS = JSON.parse(fs.readFileSync(REST_DAYS_FIXTURE, "utf8")) as Record<string, string>;
delete REST_DAYS._about;

const HOUR_MS = 60 * 60_000;
const TEN_MINUTES_MS = 10 * 60_000;
const NOW = new Date("2026-10-16T16:30:00Z");
const YEAR_2026 = {
  _id: 2026,
  holidays: [
    { date: "2026-03-02", name: "대체공휴일(삼일절)" },
    { date: "2026-06-03", name: "전국동시지방선거" },
  ],
  fetchedAt: new Date("2026-10-16T03:00:00Z"),
};

let repository: CalendarRepository;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "queueMicrotask", "setImmediate"] });
  toArray.mockResolvedValue([YEAR_2026]);
  findOne.mockReset();
  repository = new CalendarRepository();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("CalendarRepository.listPublicHolidayYears", () => {
  it("reads every stored year from public_holidays, projected and bounded", async () => {
    const years = await repository.listPublicHolidayYears();

    expect(years).toEqual([YEAR_2026]);
    expect(mongoCollection).toHaveBeenCalledWith(config.mongo.dbName, "public_holidays");
    expect(find).toHaveBeenCalledWith({}, { projection: { _id: 1, holidays: 1, fetchedAt: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("reads once every ten minutes, not once per call", async () => {
    await repository.listPublicHolidayYears();
    jest.advanceTimersByTime(TEN_MINUTES_MS - 1);
    await repository.listPublicHolidayYears();
    const readsWithinTenMinutes = find.mock.calls.length;

    jest.advanceTimersByTime(1);
    await repository.listPublicHolidayYears();

    expect(readsWithinTenMinutes).toBe(1);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it("sees a holiday the poller stored ten minutes later", async () => {
    await repository.listPublicHolidayYears();
    const announced = { ...YEAR_2026, holidays: [...YEAR_2026.holidays, { date: "2026-10-20", name: "임시공휴일" }] };
    toArray.mockResolvedValue([announced]);

    jest.advanceTimersByTime(TEN_MINUTES_MS);
    const years = await repository.listPublicHolidayYears();

    expect(years).toEqual([announced]);
  });

  it("serves the last good years when a reload fails within the day", async () => {
    await repository.listPublicHolidayYears();
    jest.advanceTimersByTime(HOUR_MS);
    toArray.mockRejectedValue(new Error("cluster unreachable"));

    await expect(repository.listPublicHolidayYears()).resolves.toEqual([YEAR_2026]);
  });

  it("rejects when the first read fails, with nothing to serve", async () => {
    toArray.mockRejectedValue(new Error("cluster unreachable"));

    await expect(repository.listPublicHolidayYears()).rejects.toThrow("cluster unreachable");
  });
});

describe("CalendarRepository.listPublicHolidayYears parses what the crawler wrote", () => {
  it("leaves out and logs a year that does not parse, keyed by its _id, and keeps the rest", async () => {
    const year2027 = { _id: 2027, holidays: [{ date: "2027-02-30", name: "설날" }], fetchedAt: YEAR_2026.fetchedAt };
    const stringYear = { ...YEAR_2026, _id: "2025" };
    toArray.mockResolvedValue([YEAR_2026, year2027, stringYear]);

    const years = await repository.listPublicHolidayYears();

    expect(years).toEqual([YEAR_2026]);
    expect(mockLogger.error).toHaveBeenCalledWith(
      { event: "calendar.public_holidays.invalid_document", invalid: ["2027: holidays.0.date", "2025: _id"] },
      expect.any(String),
    );
  });
});

describe("CalendarRepository.findRestDays", () => {
  it("reads one document by _id from the content database's datasets, projecting the revision and data, bounded", async () => {
    findOne.mockResolvedValue({ _id: "skku-rest-days", revision: 2, data: REST_DAYS });

    await repository.findRestDays();

    expect(mongoCollection).toHaveBeenCalledWith(config.content.dbName, config.content.collections.datasets);
    expect(findOne).toHaveBeenCalledWith({ _id: "skku-rest-days" }, { projection: { revision: 1, data: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("returns the revision and the rest days, yearly and one-off", async () => {
    findOne.mockResolvedValue({ _id: "skku-rest-days", revision: 2, data: { ...REST_DAYS, "2027-03-02": "학사휴교" } });

    const stored = await repository.findRestDays();

    expect(stored).toEqual({
      revision: 2,
      restDays: { exact: new Map([["2027-03-02", "학사휴교"]]), annual: new Map([["09-25", "건학기념일"], ["09-28", "공자탄신일"]]) },
    });
    expect(mockLogger.error).not.toHaveBeenCalled();
  });

  it("returns null for a missing document, logged at error", async () => {
    findOne.mockResolvedValue(null);

    const stored = await repository.findRestDays();

    expect(stored).toBeNull();
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "calendar.rest_days.missing", dataset: "skku-rest-days" });
  });

  it("returns null for a document that fails the schema, logged at error with its revision and the key", async () => {
    findOne.mockResolvedValue({ _id: "skku-rest-days", revision: 3, data: { ...REST_DAYS, "02-30": "휴일" } });

    const stored = await repository.findRestDays();

    expect(stored).toBeNull();
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "calendar.rest_days.invalid", revision: 3 });
    expect(logText(mockLogger.error.mock.calls[0])).toMatch(/data\.02-30: /);
  });

  it("logs a missing dataset at most once a minute, then with the lines it held back", async () => {
    findOne.mockResolvedValue(null);
    await repository.findRestDays();
    await repository.findRestDays();
    jest.advanceTimersByTime(60_000);

    await repository.findRestDays();

    expect(mockLogger.error.mock.calls.map(([fields]) => fields.suppressed)).toEqual([0, 1]);
  });

  it("logs an invalid revision at most once a minute, and a new invalid revision at once", async () => {
    findOne.mockResolvedValue({ _id: "skku-rest-days", revision: 3, data: { "02-30": "휴일" } });
    await repository.findRestDays();
    await repository.findRestDays();
    findOne.mockResolvedValue({ _id: "skku-rest-days", revision: 4, data: { "02-31": "휴일" } });

    await repository.findRestDays();

    expect(mockLogger.error.mock.calls.map(([fields]) => fields.revision)).toEqual([3, 4]);
  });

  it("rejects a failing read as CalendarReadError, carrying the driver's error as its cause", async () => {
    const failure = new Error("server selection timed out");
    findOne.mockRejectedValue(failure);

    await expect(repository.findRestDays()).rejects.toMatchObject({ name: "CalendarReadError", cause: failure });
  });
});

describe("CalendarRepository.listAcademicYears", () => {
  const ACADEMIC = JSON.parse(fs.readFileSync(path.join(__dirname, "../../__tests__/nest/calendar/fixtures/academic-calendars.json"), "utf8")) as Record<
    string,
    Record<string, unknown>
  >;
  const { _id, year, contentHash, semesters, restDays } = ACADEMIC["2026"]!;
  const YEAR_2026_READ = { _id, year, contentHash, semesters, restDays };

  beforeEach(() => {
    toArray.mockResolvedValue([YEAR_2026_READ]);
  });

  it("reads every crawled year from academic_calendars in the crawler's database, projected and bounded", async () => {
    const years = await repository.listAcademicYears();

    expect(years).toEqual([YEAR_2026_READ]);
    expect(mongoCollection).toHaveBeenCalledWith(config.notices.dbName, "academic_calendars");
    expect(find).toHaveBeenCalledWith({}, { projection: { _id: 1, year: 1, contentHash: 1, semesters: 1, restDays: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
  });

  it("leaves out and logs a document that is not the shape the crawler writes, keeping the others", async () => {
    toArray.mockResolvedValue([{ ...YEAR_2026_READ, _id: "2025" }, YEAR_2026_READ]);

    const years = await repository.listAcademicYears();

    expect(years).toEqual([YEAR_2026_READ]);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(mockLogger.error.mock.calls[0][0]).toMatchObject({ event: "academic_calendar.invalid_document", invalid: ["2025: _id"] });
  });

  it("sees a year the crawler rewrote ten minutes later", async () => {
    await repository.listAcademicYears();
    const recrawled = { ...YEAR_2026_READ, contentHash: "sha256:recrawled" };
    toArray.mockResolvedValue([recrawled]);

    jest.advanceTimersByTime(TEN_MINUTES_MS);
    const years = await repository.listAcademicYears();

    expect(years).toEqual([recrawled]);
  });

  it("reads once every ten minutes, and serves the last good years when a reload fails within the day", async () => {
    await repository.listAcademicYears();
    jest.advanceTimersByTime(TEN_MINUTES_MS - 1);
    await repository.listAcademicYears();
    const readsWithinTenMinutes = find.mock.calls.length;
    toArray.mockRejectedValue(new Error("cluster unreachable"));

    jest.advanceTimersByTime(HOUR_MS);
    const years = await repository.listAcademicYears();

    expect(readsWithinTenMinutes).toBe(1);
    expect(find).toHaveBeenCalledTimes(2);
    expect(years).toEqual([YEAR_2026_READ]);
  });
});
