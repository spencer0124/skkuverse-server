/**
 * NoticesV2DetailService over the detail service, FakeNoticesDetailRepository and the real schedule and blocks
 * services and a fake link preview read: a stored notice comes back as its v2 detail with its blocks and schedule, each
 * link of its refs with its preview from one batched read or null, a missing or soft-deleted one as null, which the
 * controller answers with 404.
 *
 * A share code names the same detail. The public answer of an article is that detail as `full` for a notice marked
 * `legacyShared`, else the title and the board page as `card`, which reads no previews, copies or schedule.
 *
 * The calendar export is built from the same schedule items.
 *
 * src/infra/logger.ts is mocked: a refused block or schedule logs.
 */
import { ObjectId } from "mongodb";
import type { Clock } from "../../../infra/clock";

jest.mock("../../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

import { FakeBuildingPlaceRepository } from "../../../../__tests__/helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../../../__tests__/helpers/fakes/building/building.repository.fake";
import { FakeNoticesDetailRepository } from "../../../../__tests__/helpers/fakes/notices/notices-detail.repository.fake";
import { FakeNoticesLinkPreviewsRepository } from "../../../../__tests__/helpers/fakes/notices/notices-link-previews.repository.fake";
import { asReal } from "../../../../__tests__/helpers/fakes/public-of";
import { BuildingPlaceService } from "../../../building/place/building-place.service";
import { BuildingPlaceDisplayService } from "../../../building/place/display/building-place-display.service";
import { NoticesBlocksService } from "../../blocks/notices-blocks.service";
import { NoticesCalendarService } from "../../calendar/notices-calendar.service";
import type { NoticesDetailRepository } from "../../detail/notices-detail.repository";
import { NoticesDetailService } from "../../detail/notices-detail.service";
import type { NoticesLinkPreviewsRepository } from "../../link-previews/notices-link-previews.repository";
import { NoticesLinkPreviewsService } from "../../link-previews/notices-link-previews.service";
import type { NoticeDoc } from "../../notices.document";
import { NoticesScheduleService } from "../../schedule/notices-schedule.service";
import { NoticesV2DetailService } from "./notices-v2-detail.service";

const doc = (extra: Partial<NoticeDoc> = {}): NoticeDoc => ({
  _id: new ObjectId(),
  sourceId: "skku-notice02",
  articleNo: 1,
  title: "t",
  date: "2026-10-14",
  crawledAt: new Date("2026-10-14T00:00:00Z"),
  sourceUrl: `https://www.skku.edu/x/${extra.articleNo ?? 1}`,
  shareCode: `code${String(extra.articleNo ?? 1).padStart(4, "0")}`,
  ...extra,
});

const clock: Clock = { now: () => new Date("2026-10-22T03:00:00Z") };
let repository: FakeNoticesDetailRepository;
let previewRepository: FakeNoticesLinkPreviewsRepository;
let service: NoticesV2DetailService;

beforeEach(() => {
  repository = new FakeNoticesDetailRepository();
  const placeService = new BuildingPlaceService(
    asReal<ConstructorParameters<typeof BuildingPlaceService>[0]>(new FakeBuildingRepository()),
    asReal<ConstructorParameters<typeof BuildingPlaceService>[1]>(new FakeBuildingPlaceRepository()),
  );
  const schedules = new NoticesScheduleService(clock, new BuildingPlaceDisplayService(placeService));
  const calendars = new NoticesCalendarService(clock);
  const details = new NoticesDetailService(asReal<NoticesDetailRepository>(repository), schedules, new NoticesBlocksService(clock), calendars);
  previewRepository = new FakeNoticesLinkPreviewsRepository();
  service = new NoticesV2DetailService(details, new NoticesLinkPreviewsService(asReal<NoticesLinkPreviewsRepository>(previewRepository)), calendars);
});

describe("NoticesV2DetailService.findNotice", () => {
  it("returns the stored notice's v2 detail, and null for a missing or soft-deleted one", async () => {
    // Arrange
    repository.docs = [doc(), doc({ articleNo: 2, isDeleted: true })];

    // Act
    const found = await Promise.all([service.findNotice("skku-notice02", 1), service.findNotice("skku-notice02", 2), service.findNotice("skku-notice02", 3)]);

    // Assert
    expect(found.map((detail) => detail?.articleNo ?? null)).toEqual([1, null, null]);
  });

  it("serves the stored blocks and schedule, null for ones the schema refuses, and the edit flag", async () => {
    // Arrange
    const brief = { language: "ko", bullets: [{ text: "요약" }], version: "brief-2" };
    repository.docs = [doc({ articleNo: 1, brief, editCount: 2 }), doc({ articleNo: 2, brief: { version: "brief-1", bullets: [] }, schedule: { version: "schedule-1", items: [] } })];

    // Act
    const [stored, refused] = await Promise.all([1, 2].map((articleNo) => service.findNotice("skku-notice02", articleNo)));

    // Assert
    expect(stored).toMatchObject({ brief, isEdited: true, schedule: null });
    expect(refused).toMatchObject({ brief: null, isEdited: false, schedule: null });
  });
});

describe("NoticesV2DetailService.findNotice, the share URL", () => {
  it("serves the first-party web origin and the notice's stored share code", async () => {
    // Arrange
    repository.docs = [doc({ articleNo: 1, shareCode: "Ab3-_xYz" })];

    // Act
    const detail = await service.findNotice("skku-notice02", 1);

    // Assert
    expect(detail?.shareUrl).toBe("https://skkuverse.com/p/notices/Ab3-_xYz");
  });

  it("fails on a stored notice that has no share code, not serving a link to undefined", async () => {
    // Arrange
    repository.docs = [doc({ articleNo: 1, shareCode: undefined })];

    // Act & Assert
    await expect(service.findNotice("skku-notice02", 1)).rejects.toThrow("share code");
  });
});

describe("NoticesV2DetailService.findNotice, the other copies", () => {
  it("lists each copy of a cluster beside the others, leaves out a deleted copy, and gives an empty list to a notice alone", async () => {
    // Arrange
    const dupOf = new ObjectId();
    repository.docs = [
      doc({ articleNo: 1, sourceId: "skku-notice02", dupOf }),
      doc({ articleNo: 2, sourceId: "skku-notice03", dupOf }),
      doc({ articleNo: 3, sourceId: "skku-notice04", dupOf }),
      doc({ articleNo: 4, sourceId: "skku-notice05", dupOf, isDeleted: true }),
      doc({ articleNo: 5, sourceId: "skku-notice06" }),
    ];

    // Act
    const [first, second, third, alone] = await Promise.all([
      service.findNotice("skku-notice02", 1),
      service.findNotice("skku-notice03", 2),
      service.findNotice("skku-notice04", 3),
      service.findNotice("skku-notice06", 5),
    ]);

    // Assert
    const ref = (sourceId: string, articleNo: number, sourceName: string) => ({ sourceId, articleNo, sourceName, date: "2026-10-14", sourceUrl: `https://www.skku.edu/x/${articleNo}` });
    const [main, admission, jobs] = [ref("skku-notice02", 1, "성균관대_통합(학사)"), ref("skku-notice03", 2, "성균관대_통합(입학)"), ref("skku-notice04", 3, "성균관대_통합(취업)")];
    expect(first?.alsoPostedOn).toEqual([admission, jobs]);
    expect(second?.alsoPostedOn).toEqual([main, jobs]);
    expect(third?.alsoPostedOn).toEqual([main, admission]);
    expect(alone?.alsoPostedOn).toEqual([]);
  });
});

describe("NoticesV2DetailService.findNotice, the previews of the links", () => {
  const refs = { links: [{ url: "https://forms.gle/a", domain: "forms.gle" }, { url: "https://example.com/b", domain: "example.com" }], phones: [], emails: [], version: "refs-3" };

  it("reads the previews of the refs' links once and serves each link with its preview or null", async () => {
    // Arrange
    repository.docs = [doc({ refs })];
    previewRepository.docs = [{ _id: "https://forms.gle/a", status: "ok", title: "신청", siteName: "Forms" }, { _id: "https://example.com/b", status: "generic", title: "Example" }];

    // Act
    const detail = await service.findNotice("skku-notice02", 1);

    // Assert
    expect(previewRepository.reads).toEqual([["https://forms.gle/a", "https://example.com/b"]]);
    expect(detail?.refs?.links).toEqual([
      { url: "https://forms.gle/a", domain: "forms.gle", preview: { title: "신청", siteName: "Forms" } },
      { url: "https://example.com/b", domain: "example.com", preview: null },
    ]);
  });

  it("makes no preview read for a notice with no refs or no link, and none for a missing notice", async () => {
    // Arrange
    repository.docs = [doc({ articleNo: 1 }), doc({ articleNo: 2, refs: { links: [], phones: [{ value: "02-740-1722" }], emails: [], version: "refs-3" } })];

    // Act
    await Promise.all([service.findNotice("skku-notice02", 1), service.findNotice("skku-notice02", 2), service.findNotice("skku-notice02", 3)]);

    // Assert
    expect(previewRepository.reads).toEqual([]);
  });

  it("serves the detail with null previews when the preview read fails", async () => {
    // Arrange
    repository.docs = [doc({ refs })];
    previewRepository.failure = new Error("mongo down");

    // Act
    const detail = await service.findNotice("skku-notice02", 1);

    // Assert
    expect(detail?.refs?.links.map((link) => link.preview)).toEqual([null, null]);
  });
});

describe("NoticesV2DetailService.findNoticeByShareCode", () => {
  const refs = { links: [{ url: "https://forms.gle/a", domain: "forms.gle" }], phones: [], emails: [], version: "refs-3" };

  it("returns the detail the article's own read returns, with its previews and the other copies, and null for an unknown code or a soft-deleted notice", async () => {
    // Arrange
    const dupOf = new ObjectId();
    repository.docs = [
      doc({ articleNo: 1, shareCode: "Ab3-_xYz", refs, dupOf }),
      doc({ articleNo: 2, sourceId: "skku-notice03", dupOf }),
      doc({ articleNo: 3, shareCode: "Cd4-_wXy", isDeleted: true }),
    ];
    previewRepository.docs = [{ _id: "https://forms.gle/a", status: "ok", title: "신청", siteName: "Forms" }];

    // Act
    const [byCode, byArticle, deleted, unknown] = await Promise.all([
      service.findNoticeByShareCode("Ab3-_xYz"),
      service.findNotice("skku-notice02", 1),
      service.findNoticeByShareCode("Cd4-_wXy"),
      service.findNoticeByShareCode("Gh6-_uVw"),
    ]);

    // Assert
    expect(byCode).toEqual(byArticle);
    expect(byCode).toMatchObject({ articleNo: 1, shareUrl: "https://skkuverse.com/p/notices/Ab3-_xYz", refs: { links: [{ preview: { title: "신청", siteName: "Forms" } }] } });
    expect(byCode?.alsoPostedOn.map((copy) => copy.articleNo)).toEqual([2]);
    expect([deleted, unknown]).toEqual([null, null]);
  });
});

describe("NoticesV2DetailService.findPublicNotice", () => {
  it("answers full with the notice's v2 detail when the notice is marked legacyShared", async () => {
    // Arrange
    repository.docs = [doc({ articleNo: 1, legacyShared: true, cleanMarkdown: "본문" })];

    // Act
    const answer = await service.findPublicNotice("skku-notice02", 1);

    // Assert
    expect(answer).toEqual({ access: "full", notice: await service.findNotice("skku-notice02", 1) });
    expect(answer).toMatchObject({ access: "full", notice: { contentMarkdown: "본문" } });
  });

  it.each([[false], [undefined]])("answers the card, the title and the board page alone, when legacyShared is %j", async (legacyShared) => {
    // Arrange
    repository.docs = [doc({ articleNo: 1, legacyShared, title: "장학금 안내", cleanMarkdown: "본문", department: "학부통합(학사)" })];

    // Act
    const answer = await service.findPublicNotice("skku-notice02", 1);

    // Assert
    expect(answer).toEqual({ access: "card", notice: { title: "장학금 안내", sourceUrl: "https://www.skku.edu/x/1" } });
  });

  it("reads no preview, no copy and no schedule for a card", async () => {
    // Arrange
    repository.docs = [doc({ articleNo: 1, refs: { links: [{ url: "https://forms.gle/a", domain: "forms.gle" }], phones: [], emails: [], version: "refs-3" }, dupOf: new ObjectId() })];
    const copyReads = jest.spyOn(repository, "listCopies");

    // Act
    await service.findPublicNotice("skku-notice02", 1);

    // Assert
    expect(previewRepository.reads).toEqual([]);
    expect(copyReads).not.toHaveBeenCalled();
  });

  it("returns null for a missing or soft-deleted notice, whatever it is marked", async () => {
    // Arrange
    repository.docs = [doc({ articleNo: 1, legacyShared: true, isDeleted: true })];

    // Act
    const answers = await Promise.all([service.findPublicNotice("skku-notice02", 1), service.findPublicNotice("skku-notice02", 2)]);

    // Assert
    expect(answers).toEqual([null, null]);
  });
});

describe("NoticesV2DetailService.exportCalendar", () => {
  it("exports a stored notice's schedule, and null for a notice with no exportable item or none at all", async () => {
    // Arrange
    const run = { usd: 0, ms: 0, model: "m", prompt: "p", repaired: false, warnings: [], unplaced: [], missed: [], decided: {}, missing: [], failures: 0, nextTry: null };
    const talk = { id: "D1", title: "설명회", status: "scheduled", start: { date: "2026-11-03" }, evidence: [] };
    repository.docs = [
      doc({ articleNo: 1, schedule: { version: "v", items: [talk], run } }),
      doc({ articleNo: 2 }),
      doc({ articleNo: 3, schedule: { version: "v", items: [{ ...talk, start: { date: "2026-12-01", latest: "2026-12-10" } }], run } }),
    ];

    // Act
    const exported = await Promise.all([1, 2, 3, 4].map((articleNo) => service.exportCalendar("skku-notice02", articleNo)));

    // Assert
    expect(exported.map((calendar) => calendar?.match(/^SUMMARY:.*$/m)?.[0] ?? null)).toEqual(["SUMMARY:설명회", null, null, null]);
  });
});
