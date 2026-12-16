/**
 * How `/v2/notices` and `/v2/notices/source/:sourceId` page: across the date shapes the boards stored over time, and
 * with one row per article when several boards hold copies of it.
 *
 * The app boots the notices modules through the production pipeline (buildTestApp). The list repository is a typed
 * fake and the clock is fixed.
 */
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ObjectId } from "mongodb";
import request from "supertest";
import { Clock } from "../../../src/infra/clock";
import { NoticesListModule } from "../../../src/notices/list/notices-list.module";
import { NoticesListRepository } from "../../../src/notices/list/notices-list.repository";
import type { NoticeDoc } from "../../../src/notices/notices.document";
import { NoticesModule } from "../../../src/notices/notices.module";
import { NoticesV2ListModule } from "../../../src/notices/v2/list/notices-v2-list.module";
import { noticeListV2 } from "../../../src/notices/v2/list/notices-v2-list.wire";
import { NoticesV2Module } from "../../../src/notices/v2/notices-v2.module";
import { RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeNoticesListRepository } from "../../helpers/fakes/notices/notices-list.repository.fake";
import { FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const NOW = new Date("2026-04-11T03:00:00.000Z");
const fakeClock: Clock = { now: () => NOW };

let app: NestExpressApplication;
const listRepository = new FakeNoticesListRepository();

function rawDoc(overrides: Record<string, unknown> = {}): NoticeDoc {
  return {
    _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1"),
    sourceId: "skku-main",
    articleNo: 136023,
    department: "학부통합(학사)",
    title: "[모집] 테스트",
    date: "2026-04-10",
    views: 100,
    sourceUrl: "https://skku/x",
    crawledAt: new Date("2026-04-10T03:00:00.000Z"),
    ...overrides,
  } as NoticeDoc;
}

const articleNos = (res: request.Response): number[] => res.body.data.notices.map((notice: { articleNo: number }) => notice.articleNo);

beforeAll(async () => {
  app = await buildTestApp({
    imports: [NoticesModule, NoticesListModule, NoticesV2Module, NoticesV2ListModule],
    overrides: [
      { provide: RequestAuthenticator, useValue: new FakeRequestAuthenticator() },
      { provide: NoticesListRepository, useValue: listRepository },
      { provide: Clock, useValue: fakeClock },
    ],
    role: "api",
  });
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  listRepository.docs = [];
});

describe("GET /v2/notices, paging across stored date shapes", () => {
  // EVIDENCE: boards crawled before 2026-08-06 store `date` with a time ("2026-07-21 11:15"); the cursor carries it.
  const shapes = [
    { articleNo: 1, sourceId: "korean-undergrad", date: "2026-08-12" },
    { articleNo: 2, sourceId: "liberalarts-undergrad", date: "2026-07-21 11:15" },
    { articleNo: 3, sourceId: "korean-undergrad", date: "2026-07-21 11:15" },
    { articleNo: 4, sourceId: "liberalarts-undergrad", date: "2026-07-21 09:00" },
    { articleNo: 5, sourceId: "korean-undergrad", date: "2026-07-21" },
    { articleNo: 6, sourceId: "liberalarts-undergrad", date: "2026-07-20 18:30" },
  ];

  it("walks every page to the end, each notice once, newest first", async () => {
    // Arrange
    listRepository.docs = shapes.map((shape) => rawDoc({ ...shape, _id: new ObjectId(`66a1b2c3d4e5f6a7b8c9d00${shape.articleNo}`) }));
    const served: number[] = [];
    const statuses: number[] = [];
    let cursor: string | null = null;

    // Act
    do {
      const res: request.Response = await request(app.getHttpServer()).get(`/v2/notices?sourceIds=korean-undergrad,liberalarts-undergrad&limit=2${cursor ? `&cursor=${cursor}` : ""}`);
      statuses.push(res.status);
      served.push(...articleNos(res));
      cursor = res.body.data?.nextCursor ?? null;
    } while (cursor !== null && statuses.length < 10);

    // Assert
    expect(statuses).toEqual([200, 200, 200]);
    expect(served).toEqual([1, 3, 2, 4, 5, 6]);
  });
});

describe("GET /v2/notices, one row per article on several boards", () => {
  // Three copies of one article on skku-notice03 and skku-notice08: the first in list order is served, though the one on
  // skku-notice08 was crawled last.
  const ANCHOR = new ObjectId("66a1b2c3d4e5f6a7b8c9d300");
  const copies = (): NoticeDoc[] => [
    rawDoc({ _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d305"), articleNo: 305, sourceId: "skku-notice03", date: "2026-04-10", dupOf: ANCHOR }),
    rawDoc({ _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d304"), articleNo: 304, sourceId: "skku-notice08", date: "2026-04-09" }),
    rawDoc({ _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d303"), articleNo: 303, sourceId: "skku-notice08", date: "2026-04-08", dupOf: ANCHOR, crawledAt: new Date("2026-04-10T09:00:00.000Z") }),
    rawDoc({ _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d302"), articleNo: 302, sourceId: "skku-notice03", date: "2026-04-07" }),
    rawDoc({ _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d301"), articleNo: 301, sourceId: "skku-notice03", date: "2026-04-06", dupOf: ANCHOR }),
  ];

  it("serves the first copy in list order at its own place in the list, and the article on no other page", async () => {
    // Arrange
    listRepository.docs = copies();

    // Act
    const first = await request(app.getHttpServer()).get("/v2/notices?sourceIds=skku-notice03,skku-notice08&limit=2");
    const second = await request(app.getHttpServer()).get(`/v2/notices?sourceIds=skku-notice03,skku-notice08&limit=2&cursor=${first.body.data.nextCursor}`);

    // Assert
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(articleNos(first)).toEqual([305, 304]);
    expect(first.body.data.notices[0]).toMatchObject({ sourceId: "skku-notice03", articleNo: 305 });
    expect(first.body.data.hasMore).toBe(true);
    expect(articleNos(second)).toEqual([302]);
    expect(second.body.data).toMatchObject({ hasMore: false, nextCursor: null });
    expectWire(noticeListV2, first.body.data);
  });

  it("serves a board's own reposts once on the list of one board, as the newest copy", async () => {
    // Arrange
    listRepository.docs = copies();

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice03");

    // Assert
    expect(res.status).toBe(200);
    expect(articleNos(res)).toEqual([305, 302]);
  });
});
