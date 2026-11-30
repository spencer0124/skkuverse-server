/**
 * NoticesV2PlacesService over the in-memory placed-notices and building repositories: it answers the window asked, or
 * today in Asia/Seoul on the Clock and the six days after it, from the earliest copy of each notice, parsing each stored
 * schedule and answering each window once per read rather than once per request, and a failed read reaches the caller.
 *
 * src/infra/logger.ts is mocked.
 */
jest.mock("../../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

import { ObjectId } from "mongodb";
import { storedBuilding } from "../../../../__tests__/helpers/building/buildings";
import { FakeBuildingPlaceRepository } from "../../../../__tests__/helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../../../__tests__/helpers/fakes/building/building.repository.fake";
import { FakeNoticesV2PlacesRepository } from "../../../../__tests__/helpers/fakes/notices/notices-v2-places.repository.fake";
import { asReal } from "../../../../__tests__/helpers/fakes/public-of";
import { BuildingPlaceService } from "../../../building/place/building-place.service";
import { BuildingPlaceDisplayService } from "../../../building/place/display/building-place-display.service";
import type { Clock } from "../../../infra/clock";
import type { NoticeDoc } from "../../notices.document";
import { NoticesScheduleService } from "../../schedule/notices-schedule.service";
import { NoticesV2PlacesService } from "./notices-v2-places.service";

const NOW = new Date("2026-11-30T16:30:00.000Z");
const RUN = { usd: 0, ms: 0, model: "m", prompt: "p", repaired: false, warnings: [], unplaced: [], missed: [], decided: {}, missing: [], failures: 0, nextTry: null };

const notice = (n: number, date: string, extra: Partial<NoticeDoc> = {}): NoticeDoc => ({
  _id: new ObjectId(n.toString(16).padStart(24, "0")),
  sourceId: "skku-notice02",
  articleNo: 1000 + n,
  title: `공지 ${n}`,
  date: "2026-11-20",
  crawledAt: new Date("2026-11-20T03:00:00.000Z"),
  sourceUrl: "https://www.skku.edu/x",
  schedule: { version: "schedule-2", items: [{ id: "i1", title: "설명회", status: "scheduled", start: { date }, places: [{ text: "경영관", id: "building:hssc:133", campus: "hssc" }], evidence: [] }], run: RUN },
  ...extra,
});

let placed: FakeNoticesV2PlacesRepository;
let schedules: NoticesScheduleService;
let service: NoticesV2PlacesService;

beforeEach(() => {
  placed = new FakeNoticesV2PlacesRepository();
  const buildings = new FakeBuildingRepository();
  buildings.buildings = [storedBuilding({ _id: 12, buildNo: "133", campus: "hssc", name: { ko: "경영관", en: "" } })];
  const clock: Clock = { now: () => NOW };
  const places = new BuildingPlaceDisplayService(new BuildingPlaceService(asReal<ConstructorParameters<typeof BuildingPlaceService>[0]>(buildings), asReal<ConstructorParameters<typeof BuildingPlaceService>[1]>(new FakeBuildingPlaceRepository())));
  schedules = new NoticesScheduleService(clock, places);
  service = new NoticesV2PlacesService(asReal<ConstructorParameters<typeof NoticesV2PlacesService>[0]>(placed), schedules, clock);
});

describe("NoticesV2PlacesService.describeWindow", () => {
  it("answers today in Asia/Seoul and the six days after it when no window is asked, not from the UTC date, and the window asked otherwise", async () => {
    // Arrange
    placed.docs = [notice(1, "2026-12-01"), notice(2, "2026-11-30"), notice(3, "2026-12-07"), notice(4, "2026-12-08")];

    // Act
    const week = await service.describeWindow(null);
    const asked = await service.describeWindow({ from: "2026-11-30", to: "2026-11-30" });

    // Assert
    expect([week.from, week.to]).toEqual(["2026-12-01", "2026-12-07"]);
    expect(week.buildings.flatMap(({ items }) => items.map((item) => item.notice.articleNo))).toEqual([1001, 1003]);
    expect(asked.buildings.flatMap(({ items }) => items.map((item) => item.notice.articleNo))).toEqual([1002]);
  });

  it("shows a notice posted on several boards as its earliest copy", async () => {
    // Arrange
    placed.docs = [notice(9, "2026-12-01", { sourceId: "skku-main", dupOf: new ObjectId((3).toString(16).padStart(24, "0")) }), notice(3, "2026-12-01")];

    // Act
    const day = await service.describeWindow({ from: "2026-12-01", to: "2026-12-01" });

    // Assert
    expect(day.buildings.flatMap(({ items }) => items.map((item) => item.notice))).toEqual([{ sourceId: "skku-notice02", articleNo: 1003, title: "공지 3", department: null }]);
  });

  it("parses each stored schedule once per read, not once per request, and again once the read returns new rows", async () => {
    // Arrange
    placed.docs = [notice(1, "2026-12-01"), notice(2, "2026-12-02")];
    const parse = jest.spyOn(schedules, "parseSchedule");

    // Act
    await service.describeWindow({ from: "2026-12-01", to: "2026-12-01" });
    await service.describeWindow({ from: "2026-12-02", to: "2026-12-02" });
    const parsedPerRead = parse.mock.calls.length;
    placed.docs = [notice(1, "2026-12-01")];
    const day = await service.describeWindow({ from: "2026-12-02", to: "2026-12-02" });

    // Assert
    expect(parsedPerRead).toBe(2);
    expect(parse).toHaveBeenCalledTimes(3);
    expect(day.buildings).toEqual([]);
  });

  it("answers a window once per read: asked again, the same answer, and a new one once the read returns new rows", async () => {
    // Arrange
    placed.docs = [notice(1, "2026-12-01")];
    const first = await service.describeWindow({ from: "2026-12-01", to: "2026-12-01" });

    // Act
    const again = await service.describeWindow({ from: "2026-12-01", to: "2026-12-01" });
    placed.docs = [notice(2, "2026-12-01")];
    const reread = await service.describeWindow({ from: "2026-12-01", to: "2026-12-01" });

    // Assert
    expect(again).toBe(first);
    expect(reread.buildings.flatMap(({ items }) => items.map((item) => item.notice.articleNo))).toEqual([1002]);
  });

  it("computes a window two requests ask at once a single time, and keeps no failed computation", async () => {
    // Arrange
    placed.docs = [notice(1, "2026-12-01")];
    const compute = jest.spyOn(schedules, "describeWindow");
    const window = { from: "2026-12-01", to: "2026-12-07" };

    // Act
    const [first, second] = await Promise.all([service.describeWindow(window), service.describeWindow(window)]);
    compute.mockRejectedValueOnce(new Error("building down"));
    const failed = service.describeWindow({ from: "2026-12-02", to: "2026-12-02" });
    await expect(failed).rejects.toThrow("building down");
    const retried = await service.describeWindow({ from: "2026-12-02", to: "2026-12-02" });

    // Assert
    expect(second).toBe(first);
    expect(compute).toHaveBeenCalledTimes(3);
    expect(retried.buildings).toEqual([]);
  });

  it("rejects when the read fails", async () => {
    // Arrange
    placed.failWith = new Error("cluster unreachable");

    // Act & Assert
    await expect(service.describeWindow({ from: "2026-12-01", to: "2026-12-01" })).rejects.toThrow("cluster unreachable");
  });
});
