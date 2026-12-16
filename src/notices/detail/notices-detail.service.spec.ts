/**
 * NoticesDetailService over FakeNoticesDetailRepository: a stored notice comes back as its row with the schedule from the
 * real NoticesScheduleService and the blocks from the real NoticesBlocksService, by article or by share code; a missing or
 * soft-deleted one comes back as null, and a notice's other copies are listed by its cluster.
 *
 * src/infra/logger.ts is mocked: a refused schedule logs `notices.schedule.unparsed`.
 */
import { ObjectId } from "mongodb";
import type { Clock } from "../../infra/clock";

jest.mock("../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

import { FakeBuildingPlaceRepository } from "../../../__tests__/helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../../__tests__/helpers/fakes/building/building.repository.fake";
import { FakeNoticesDetailRepository } from "../../../__tests__/helpers/fakes/notices/notices-detail.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import { BuildingPlaceService } from "../../building/place/building-place.service";
import { BuildingPlaceDisplayService } from "../../building/place/display/building-place-display.service";
import { NoticesBlocksService } from "../blocks/notices-blocks.service";
import type { NoticeDoc } from "../notices.document";
import { NoticesScheduleService } from "../schedule/notices-schedule.service";
import type { NoticesDetailRepository } from "./notices-detail.repository";
import { NoticesDetailService } from "./notices-detail.service";

const doc = (extra: Partial<NoticeDoc> = {}): NoticeDoc => ({
  _id: new ObjectId(),
  sourceId: "skku-notice02",
  articleNo: 1,
  title: "t",
  date: "2026-10-14",
  crawledAt: new Date("2026-10-14T00:00:00Z"),
  sourceUrl: "u",
  ...extra,
});

const RUN = { usd: 0, ms: 0, model: "m", prompt: "p", repaired: false, warnings: [], unplaced: [], missed: [], decided: {}, missing: [], failures: 0, nextTry: null };
const storedSchedule = { version: "v", items: [{ id: "D1", title: "설명회", status: "scheduled", start: { date: "2026-11-03" }, evidence: [] }], run: RUN };

const clock: Clock = { now: () => new Date("2026-10-22T03:00:00Z") };
let repository: FakeNoticesDetailRepository;
let service: NoticesDetailService;

beforeEach(() => {
  repository = new FakeNoticesDetailRepository();
  const placeService = new BuildingPlaceService(
    asReal<ConstructorParameters<typeof BuildingPlaceService>[0]>(new FakeBuildingRepository()),
    asReal<ConstructorParameters<typeof BuildingPlaceService>[1]>(new FakeBuildingPlaceRepository()),
  );
  const schedules = new NoticesScheduleService(clock, new BuildingPlaceDisplayService(placeService));
  service = new NoticesDetailService(asReal<NoticesDetailRepository>(repository), schedules, new NoticesBlocksService(clock));
});

describe("NoticesDetailService.findNoticeParts", () => {
  it("returns the stored row with its schedule and blocks, and null for a missing or soft-deleted notice", async () => {
    // Arrange
    const brief = { language: "ko", bullets: [{ text: "요약" }], version: "brief-2" };
    repository.docs = [doc({ articleNo: 1, schedule: storedSchedule, brief }), doc({ articleNo: 2, isDeleted: true })];

    // Act
    const [stored, deleted, missing] = await Promise.all([1, 2, 3].map((articleNo) => service.findNoticeParts("skku-notice02", articleNo)));

    // Assert
    expect(stored?.doc.articleNo).toBe(1);
    expect(stored?.schedule?.map((item) => item.id)).toEqual(["D1"]);
    expect(stored?.blocks).toEqual({ brief, audience: null, refs: null });
    expect([deleted, missing]).toEqual([null, null]);
  });
});

describe("NoticesDetailService.findNoticePartsByShareCode", () => {
  it("returns the row the share code names with its schedule and blocks, and null for an unknown code or a soft-deleted notice", async () => {
    // Arrange
    const brief = { language: "ko", bullets: [{ text: "요약" }], version: "brief-2" };
    repository.docs = [
      doc({ articleNo: 1, shareCode: "Ab3-_xYz", schedule: storedSchedule, brief }),
      doc({ articleNo: 2, shareCode: "Cd4-_wXy", isDeleted: true }),
      doc({ articleNo: 3, shareCode: "Ef5-_vWx" }),
    ];

    // Act
    const [stored, deleted, unknown] = await Promise.all(["Ab3-_xYz", "Cd4-_wXy", "Gh6-_uVw"].map((code) => service.findNoticePartsByShareCode(code)));

    // Assert
    expect(stored?.doc.articleNo).toBe(1);
    expect(stored?.schedule?.map((item) => item.id)).toEqual(["D1"]);
    expect(stored?.blocks).toEqual({ brief, audience: null, refs: null });
    expect([deleted, unknown]).toEqual([null, null]);
  });
});

describe("NoticesDetailService.findNoticeRow", () => {
  it("returns the stored row alone, its legacy-shared flag included, and null for a missing or soft-deleted notice", async () => {
    // Arrange
    repository.docs = [doc({ articleNo: 1, shareCode: "Ab3-_xYz", legacyShared: true }), doc({ articleNo: 2, isDeleted: true })];

    // Act
    const [stored, deleted, missing] = await Promise.all([1, 2, 3].map((articleNo) => service.findNoticeRow("skku-notice02", articleNo)));

    // Assert
    expect(stored).toMatchObject({ articleNo: 1, shareCode: "Ab3-_xYz", legacyShared: true });
    expect(stored).not.toHaveProperty("blocks");
    expect([deleted, missing]).toEqual([null, null]);
  });
});

describe("NoticesDetailService.listCopies", () => {
  it("lists the other undeleted copies of the notice's cluster by source, and none for a notice alone in it", async () => {
    // Arrange
    const dupOf = new ObjectId();
    const alone = doc({ articleNo: 9, sourceId: "skku-notice04" });
    repository.docs = [
      doc({ articleNo: 1, sourceId: "skku-notice03", dupOf }),
      doc({ articleNo: 2, sourceId: "skku-notice06", dupOf }),
      doc({ articleNo: 3, sourceId: "skku-notice02", dupOf }),
      doc({ articleNo: 4, sourceId: "skku-notice05", dupOf, isDeleted: true }),
      doc({ articleNo: 5, sourceId: "skku-notice07", dupOf: new ObjectId() }),
      alone,
    ];
    const self = repository.docs[0]!;

    const reads = jest.spyOn(repository, "listCopies");

    // Act
    const [others, none] = await Promise.all([service.listCopies({ _id: self._id, dupOf }), service.listCopies(alone)]);

    // Assert
    expect(others).toEqual([
      { sourceId: "skku-notice02", articleNo: 3, date: "2026-10-14", sourceUrl: "u" },
      { sourceId: "skku-notice06", articleNo: 2, date: "2026-10-14", sourceUrl: "u" },
    ]);
    expect(none).toEqual([]);
    expect(reads).toHaveBeenCalledTimes(1);
  });
});
