/**
 * Real production notice documents through the server's read path:
 * the documents in fixtures/prod-notice-documents.json, deserialized from Extended JSON into the BSON types the
 * driver hands over, are served by the list and detail routes, and every response parses with its published
 * wire schema. A drift between what the crawler stores and what the server types (an `articleNo` stored as a
 * string, a date shape the cursor refuses, a null where a string is published) fails here.
 *
 * The app boots the list and detail modules through the production pipeline; only their repositories are
 * doubles, typed fakes that apply the real reads' filters and projections. The clock is fixed.
 */
import fs from "fs";
import path from "path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { BSON } from "mongodb";
import request from "supertest";
import { BuildingRepository } from "../../../src/building/building.repository";
import { BuildingPlaceRepository } from "../../../src/building/place/building-place.repository";
import { Clock } from "../../../src/infra/clock";
import { NoticesDetailModule } from "../../../src/notices/detail/notices-detail.module";
import { NoticesDetailRepository } from "../../../src/notices/detail/notices-detail.repository";
import { NoticesLinkPreviewsRepository } from "../../../src/notices/link-previews/notices-link-previews.repository";
import { NoticesListModule } from "../../../src/notices/list/notices-list.module";
import { NoticesListRepository } from "../../../src/notices/list/notices-list.repository";
import type { NoticeDoc } from "../../../src/notices/notices.document";
import { NoticesModule } from "../../../src/notices/notices.module";
import { NoticesV2DetailModule } from "../../../src/notices/v2/detail/notices-v2-detail.module";
import { noticeDetailV2 } from "../../../src/notices/v2/detail/notices-v2-detail.wire";
import { NoticesV2ListModule } from "../../../src/notices/v2/list/notices-v2-list.module";
import { noticeListV2 } from "../../../src/notices/v2/list/notices-v2-list.wire";
import { NoticesV2Module } from "../../../src/notices/v2/notices-v2.module";
import { RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeBuildingPlaceRepository } from "../../helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../helpers/fakes/building/building.repository.fake";
import { FakeNoticesDetailRepository } from "../../helpers/fakes/notices/notices-detail.repository.fake";
import { FakeNoticesLinkPreviewsRepository } from "../../helpers/fakes/notices/notices-link-previews.repository.fake";
import { FakeNoticesListRepository } from "../../helpers/fakes/notices/notices-list.repository.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/prod-notice-documents.json"), "utf8")) as { documents: unknown[] };
const documents = FIXTURE.documents.map((document) => BSON.EJSON.deserialize(document as BSON.Document, { relaxed: true }) as NoticeDoc);
const fakeClock: Clock = { now: () => new Date("2026-10-16T03:00:00.000Z") };

let app: NestExpressApplication;
let httpServer: import("http").Server;
const listRepository = new FakeNoticesListRepository();
const detailRepository = new FakeNoticesDetailRepository();

beforeAll(async () => {
  app = await buildTestApp({
    imports: [NoticesModule, NoticesListModule, NoticesDetailModule, NoticesV2Module, NoticesV2ListModule, NoticesV2DetailModule],
    overrides: [
      { provide: RequestAuthenticator, useValue: new FakeRequestAuthenticator() },
      { provide: NoticesLinkPreviewsRepository, useValue: new FakeNoticesLinkPreviewsRepository() },
      { provide: NoticesListRepository, useValue: listRepository },
      { provide: NoticesDetailRepository, useValue: detailRepository },
      { provide: BuildingRepository, useValue: new FakeBuildingRepository() },
      { provide: BuildingPlaceRepository, useValue: new FakeBuildingPlaceRepository() },
      { provide: Clock, useValue: fakeClock },
    ],
    role: "api",
  });
  httpServer = app.getHttpServer();
  listRepository.docs = documents;
  // WHY: the fixture predates the share code, which the v2 detail refuses to serve a notice without.
  detailRepository.docs = documents.map((doc, index) => ({ ...doc, shareCode: `Ab3-_x${String(index).padStart(2, "0")}` }));
});

afterAll(async () => {
  await app.close();
});

describe("production notice documents", () => {
  it("deserialize into the types NoticeDoc declares for the fields every read uses", () => {
    // Act
    const shapes = documents.map((doc) => [typeof doc.articleNo, typeof doc.date, doc.crawledAt instanceof Date, doc._id instanceof BSON.ObjectId]);

    // Assert
    expect(shapes).toEqual(documents.map(() => ["number", "string", true, true]));
  });

  it("page through GET /v2/notices one at a time, each page a published list body", async () => {
    // Arrange
    const sourceIds = [...new Set(documents.map((doc) => doc.sourceId))].join(",");
    const served: string[] = [];
    let cursor: string | null = null;

    // Act
    do {
      const query: string = `/v2/notices?sourceIds=${sourceIds}&limit=1${cursor ? `&cursor=${cursor}` : ""}`;
      const res = await request(httpServer).get(query);
      expect(res.status).toBe(200);
      expectWire(noticeListV2, res.body.data);
      served.push(...res.body.data.notices.map((notice: { sourceId: string; articleNo: number }) => `${notice.sourceId}/${notice.articleNo}`));
      cursor = res.body.data.nextCursor;
    } while (cursor !== null && served.length <= documents.length);

    // Assert
    expect([...served].sort()).toEqual(documents.map((doc) => `${doc.sourceId}/${doc.articleNo}`).sort());
  });

  it.each(documents.map((doc) => [doc.sourceId, doc.articleNo] as const))(
    "serve GET /v2/notices/%s/%s as a published detail body",
    async (sourceId, articleNo) => {
      // Act
      const res = await request(httpServer).get(`/v2/notices/${sourceId}/${articleNo}`);

      // Assert
      expect(res.status).toBe(200);
      expectWire(noticeDetailV2, res.body.data);
      expect(res.body.data.articleNo).toBe(articleNo);
    },
  );
});
