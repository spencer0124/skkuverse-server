/**
 * NoticesScheduleService over building's in-memory place repositories: the one door a stored `schedule` reaches a flow
 * through.
 *
 * describeSchedule serves the items in timeline order with their occurrences, each stored place id of an item or a
 * part named by building, and null for a notice with no schedule, an empty one, or one the schema refuses (a v1
 * schedule included); a refused one logs `notices.schedule.unparsed` with the notice id, at most once a minute per
 * notice on the Clock. When building cannot be read, every place keeps its words and the schedule still serves.
 *
 * parseSchedule hands a flow the stored items as the schema parses them, and none for a refused schedule, logged as
 * describeSchedule logs it.
 *
 * describeWindow finds, for each notice's parsed items, every item and part that touches a window of days, in stored
 * order, each with every occurrence that touches the window, in time order, and each of its places (`places`, else the
 * single `place`) named by building with the place sheet it opens, null for a place building names none for. A window
 * grouped by building has nothing to show without building, so a failed building read rejects, unless no entry of the
 * window has a stored place id.
 *
 * src/infra/logger.ts is mocked.
 */
import fs from "fs";
import path from "path";
import { ObjectId } from "mongodb";
import type { Clock } from "../../infra/clock";

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);

import { logText } from "../../../__tests__/helpers/log-text";
import { FakeBuildingPlaceRepository } from "../../../__tests__/helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../../__tests__/helpers/fakes/building/building.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { BuildNo, SpaceCd } from "../../building/building.types";
import { BuildingPlaceService } from "../../building/place/building-place.service";
import { BuildingPlaceDisplayService } from "../../building/place/display/building-place-display.service";
import { storedBuilding } from "../../../__tests__/helpers/building/buildings";
import { NOTICES_SCHEDULE_LOG_INTERVAL_MS } from "./notices-schedule.constants";
import { NoticesScheduleService } from "./notices-schedule.service";

const FIXTURE = path.join(__dirname, "../../../__tests__/nest/notices/fixtures/notice-schedule.stored.json");
const SCHEDULE = (JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as { schedule: { version: string; items: Array<Record<string, unknown>>; run: Record<string, unknown> } }).schedule;

const NOTICE_ID = new ObjectId("6a5ed9e520097db8672d2097");
const START = new Date("2026-11-22T03:00:00.000Z");
const notice = (schedule: unknown) => ({ _id: NOTICE_ID, dupOf: null, sourceUrl: "https://www.skku.edu/x", schedule });

let instant: Date;
let buildings: FakeBuildingRepository;
let service: NoticesScheduleService;

beforeEach(() => {
  jest.clearAllMocks();
  instant = START;
  buildings = new FakeBuildingRepository();
  buildings.buildings = [storedBuilding({ _id: 12, buildNo: "133", campus: "hssc", name: { ko: "경영관", en: "" } })];
  const places = new FakeBuildingPlaceRepository();
  places.spaces = [{ spaceCd: "33B101" as SpaceCd, buildNo: "133" as BuildNo, campus: "hssc", floor: { ko: "지하1층", en: "" }, name: { ko: "계단강의실", en: "" }, buildingName: { ko: "경영관", en: "" }, conspaceCd: null }];
  const clock: Clock = { now: () => instant };
  service = new NoticesScheduleService(clock, new BuildingPlaceDisplayService(new BuildingPlaceService(asReal<ConstructorParameters<typeof BuildingPlaceService>[0]>(buildings), asReal<ConstructorParameters<typeof BuildingPlaceService>[1]>(places))));
});

describe("NoticesScheduleService.describeSchedule", () => {
  it("serves every stored item in timeline order, a place building knows by its name and building sheet, and logs nothing", async () => {
    // Act
    const items = await service.describeSchedule(notice(SCHEDULE));

    // Assert
    expect(items?.map((item) => item.id)).toEqual(["1a2b3c4d", "6f708192", "2b3c4d5e", "708192a3", "5e6f7081"]);
    expect(items?.map((item) => item.place ?? null)).toEqual([
      null,
      null,
      { text: "경영관 33B101호", name: "경영관 33B101", mapTarget: { skkuId: 12, spaceCd: "33B101" } },
      null,
      { text: "롯데인재개발원 오산캠퍼스", name: null, mapTarget: null },
    ]);
    expect(items?.[2]?.parts?.map((part) => part.place ?? null)).toEqual([null, { text: "경영관", name: "경영관 33", mapTarget: { skkuId: 12, spaceCd: null } }]);
    expect(items?.[4]?.occurrences.map((occurrence) => occurrence.start?.date)).toEqual(["2026-11-04", "2026-11-11", "2026-11-18", "2026-12-02", "2026-12-09", "2026-12-16"]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ["no schedule", undefined],
    ["a null schedule", null],
    ["an empty schedule", { ...SCHEDULE, items: [] }],
  ])("serves null for %s, and logs nothing", async (_case, schedule) => {
    // Act & Assert
    await expect(service.describeSchedule(notice(schedule))).resolves.toBeNull();
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("serves null for a schedule the schema refuses, logging it once a minute per notice", async () => {
    // Arrange
    const refused = { ...SCHEDULE, items: [{ ...SCHEDULE.items[0], status: "postponed" }] };

    // Act
    const first = await service.describeSchedule(notice(refused));
    await service.describeSchedule(notice(refused));
    instant = new Date(START.getTime() + NOTICES_SCHEDULE_LOG_INTERVAL_MS);
    await service.describeSchedule(notice(refused));

    // Assert
    expect(first).toBeNull();
    expect(mockLogger.warn).toHaveBeenCalledTimes(2);
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("notices.schedule.unparsed");
    expect(mockLogger.warn.mock.calls[0]![0]).toMatchObject({ noticeId: NOTICE_ID.toHexString(), paths: "items.0.status" });
    expect(mockLogger.warn.mock.calls[1]![0]).toMatchObject({ suppressed: 1 });
  });

  it("serves null for a schedule stored in the v1 shape, and logs it", async () => {
    // Arrange
    const v1 = { version: "schedule-1", items: [{ id: "D1", title: "설명회", start: { date: "2026-11-10" }, except: [], slots: [], status: "scheduled" }] };

    // Act
    const items = await service.describeSchedule(notice(v1));

    // Assert
    expect(items).toBeNull();
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("notices.schedule.unparsed");
  });

  it("keeps every place's words when building cannot be read, and logs it", async () => {
    // Arrange
    buildings.failWith = new Error("mongo down");

    // Act
    const items = await service.describeSchedule(notice(SCHEDULE));

    // Assert
    expect(items?.[2]?.place).toEqual({ text: "경영관 33B101호", name: null, mapTarget: null });
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("notices.schedule.places_unavailable");
  });
});

describe("NoticesScheduleService.parseSchedule", () => {
  it("hands over the stored items as parsed, and none for a schedule the schema refuses, which it logs", () => {
    // Arrange
    const refused = { ...SCHEDULE, items: [{ ...SCHEDULE.items[0], status: "postponed" }] };

    // Act
    const items = service.parseSchedule(notice(SCHEDULE));
    const none = service.parseSchedule(notice(refused));

    // Assert
    expect(items.map((item) => item.id)).toEqual(["5e6f7081", "1a2b3c4d", "6f708192", "2b3c4d5e", "708192a3"]);
    expect(items[3]?.places).toEqual([{ text: "경영관 33B101호", id: "space:hssc:33B101", campus: "hssc" }]);
    expect(none).toEqual([]);
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("notices.schedule.unparsed");
  });
});

describe("NoticesScheduleService.describeWindow", () => {
  const SHEET = { skkuId: 12, name: "경영관", code: "33", campus: "hssc" };

  it("finds every item and part in the window in stored order, each with its occurrences there and its places on their sheets", async () => {
    // Arrange
    const items = service.parseSchedule(notice(SCHEDULE));

    // Act
    const [entries] = await service.describeWindow([items], "2026-11-10", "2026-11-10");

    // Assert
    expect(entries).toEqual([
      { id: "6f708192", title: "수강신청 시스템 운영", status: "scheduled", occurrences: [{ start: { date: "2026-11-09", time: "09:00" }, end: { date: "2026-11-11", time: "12:00" } }], places: [] },
      {
        id: "2b3c4d5e",
        title: "진로 설명회",
        status: "tentative",
        occurrences: [{ start: { date: "2026-11-10", time: "14:00" }, end: { date: "2026-11-10", time: "16:00" } }],
        places: [{ place: { text: "경영관 33B101호", name: "경영관 33B101", mapTarget: { skkuId: 12, spaceCd: "33B101" } }, sheet: SHEET }],
      },
      { id: "3c4d5e6f", title: "1부 학과 소개", status: "tentative", occurrences: [{ start: { date: "2026-11-10", time: "14:00" }, end: { date: "2026-11-10", time: "15:00" } }], places: [] },
      {
        id: "4d5e6f70",
        title: "2부 질의응답",
        status: "tentative",
        occurrences: [{ start: { date: "2026-11-10", time: "15:00" }, end: { date: "2026-11-10", time: "16:00" } }],
        places: [{ place: { text: "경영관", name: "경영관 33", mapTarget: { skkuId: 12, spaceCd: null } }, sheet: SHEET }],
      },
    ]);
  });

  it("lists every occurrence in a week, an extra one and a weekly session included, and answers each notice apart", async () => {
    // Arrange
    const items = service.parseSchedule(notice(SCHEDULE));

    // Act
    const windows = await service.describeWindow([items, []], "2026-11-12", "2026-11-18");

    // Assert
    expect(windows.map((entries) => entries.map((entry) => [entry.id, entry.occurrences.map((occurrence) => occurrence.start?.date)]))).toEqual([
      [
        ["5e6f7081", ["2026-11-18"]],
        ["6f708192", ["2026-11-11"]],
        ["2b3c4d5e", ["2026-11-17"]],
      ],
      [],
    ]);
  });

  it("reads every place of places, and gives no sheet to a place without an id or with one building names nothing for", async () => {
    // Arrange
    const places = [{ text: "경영관 33B101호", id: "space:hssc:33B101", campus: "hssc" }, { text: "국회도서관", reason: "offcampus" }, { text: "N센터", id: "building:nsc:286", campus: "nsc" }];
    const items = service.parseSchedule(notice({ ...SCHEDULE, items: [{ id: "a1", title: "설명회", status: "scheduled", start: { date: "2026-11-10" }, places, evidence: [] }] }));

    // Act
    const [entries] = await service.describeWindow([items], "2026-11-10", "2026-11-16");

    // Assert
    expect(entries?.[0]?.places).toEqual([
      { place: { text: "경영관 33B101호", name: "경영관 33B101", mapTarget: { skkuId: 12, spaceCd: "33B101" } }, sheet: SHEET },
      { place: { text: "국회도서관", name: null, mapTarget: null }, sheet: null },
      { place: { text: "N센터", name: null, mapTarget: null }, sheet: null },
    ]);
  });

  it("rejects when building cannot be read, and answers a window whose entries store no place id without it", async () => {
    // Arrange
    const items = service.parseSchedule(notice(SCHEDULE));
    buildings.failWith = new Error("mongo down");

    // Act & Assert
    await expect(service.describeWindow([items], "2026-11-10", "2026-11-10")).rejects.toThrow("mongo down");
    await expect(service.describeWindow([items], "2026-11-11", "2026-11-11")).resolves.toEqual([[expect.objectContaining({ id: "5e6f7081" }), expect.objectContaining({ id: "6f708192" })]]);
  });

  it("lists both pieces of an occurrence a gap cuts, in time order", async () => {
    // Arrange
    const items = service.parseSchedule(notice(SCHEDULE));

    // Act
    const [entries] = await service.describeWindow([items], "2026-11-11", "2026-11-11");

    // Assert
    expect(entries?.find((entry) => entry.id === "6f708192")?.occurrences).toEqual([
      { start: { date: "2026-11-09", time: "09:00" }, end: { date: "2026-11-11", time: "12:00" } },
      { start: { date: "2026-11-11", time: "13:00" }, end: { date: "2026-11-13", time: "18:00" } },
    ]);
  });
});
