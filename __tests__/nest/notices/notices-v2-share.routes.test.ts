/**
 * The v2 routes that read a notice by its share code and answer an article number's public form: `GET
 * /v2/notices/share/:code` answers the v2 detail the article route answers, for the notice the 8-character code
 * names, and 404 for an unknown or soft-deleted one; a malformed code is 400 before any read. `share` is never read as a
 * source id. `GET /v2/notices/:sourceId/:articleNo/public` answers `{ access: "full", notice }` with that detail for a
 * notice marked `legacyShared`, else `{ access: "card", notice: { title, sourceUrl } }`, and 404 for no notice. Both
 * routes sit under the `/v2/notices` authentication, rate limit and CORS like the article route, set no Cache-Control
 * and answer a matching If-None-Match with 304.
 *
 * The app boots the notices modules through the production pipeline (buildTestApp). The detail repository and
 * building's two place repositories are typed fakes; the clock is fixed.
 */
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ObjectId } from "mongodb";
import request from "supertest";
import { BuildingRepository } from "../../../src/building/building.repository";
import { BuildingPlaceRepository } from "../../../src/building/place/building-place.repository";
import { Clock } from "../../../src/infra/clock";
import { NoticesDetailModule } from "../../../src/notices/detail/notices-detail.module";
import { NoticesDetailRepository } from "../../../src/notices/detail/notices-detail.repository";
import { NoticesLinkPreviewsRepository } from "../../../src/notices/link-previews/notices-link-previews.repository";
import type { NoticeDoc } from "../../../src/notices/notices.document";
import { NoticesModule } from "../../../src/notices/notices.module";
import { NoticesV2DetailModule } from "../../../src/notices/v2/detail/notices-v2-detail.module";
import { noticeDetailV2, noticePublicV2 } from "../../../src/notices/v2/detail/notices-v2-detail.wire";
import { NoticesV2Module } from "../../../src/notices/v2/notices-v2.module";
import { OriginTrust, RateLimitPolicy, RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeBuildingPlaceRepository } from "../../helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../helpers/fakes/building/building.repository.fake";
import { FakeNoticesDetailRepository } from "../../helpers/fakes/notices/notices-detail.repository.fake";
import { FakeNoticesLinkPreviewsRepository } from "../../helpers/fakes/notices/notices-link-previews.repository.fake";
import { FakeOriginTrust } from "../../helpers/fakes/perimeter/origin-trust.fake";
import { FakeRateLimitPolicy } from "../../helpers/fakes/perimeter/rate-limit-policy.fake";
import { FakeRequestAuthenticator, answerByBearer } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const NOW = new Date("2026-12-15T03:00:00.000Z");
const fakeClock: Clock = { now: () => NOW };
const ALLOWED_ORIGIN = "https://app.example.test";

const detailRepository = new FakeNoticesDetailRepository();
const previewRepository = new FakeNoticesLinkPreviewsRepository();
const authenticator = new FakeRequestAuthenticator();
const rateLimits = new FakeRateLimitPolicy();
const originTrust = new FakeOriginTrust();
let app: NestExpressApplication;

const idOf = (n: number): ObjectId => new ObjectId(n.toString(16).padStart(24, "0"));

const notice = (n: number, extra: Partial<NoticeDoc> = {}): NoticeDoc => ({
  _id: idOf(n),
  sourceId: "skku-notice02",
  articleNo: 1000 + n,
  title: `공지 ${n}`,
  department: "학부통합(학사)",
  date: "2026-12-10",
  views: 40 + n,
  sourceUrl: `https://www.skku.edu/x/${n}`,
  shareCode: `code${String(n).padStart(4, "0")}`,
  cleanMarkdown: `본문 ${n}`,
  attachments: [],
  editCount: 0,
  crawledAt: new Date("2026-12-01T03:00:00.000Z"),
  ...extra,
});

beforeAll(async () => {
  originTrust.trusted.add(ALLOWED_ORIGIN);
  app = await buildTestApp({
    imports: [NoticesModule, NoticesDetailModule, NoticesV2Module, NoticesV2DetailModule],
    overrides: [
      { provide: RequestAuthenticator, useValue: authenticator },
      { provide: RateLimitPolicy, useValue: rateLimits },
      { provide: OriginTrust, useValue: originTrust },
      { provide: NoticesDetailRepository, useValue: detailRepository },
      { provide: NoticesLinkPreviewsRepository, useValue: previewRepository },
      { provide: BuildingRepository, useValue: new FakeBuildingRepository() },
      { provide: BuildingPlaceRepository, useValue: new FakeBuildingPlaceRepository() },
      { provide: Clock, useValue: fakeClock },
    ],
    role: "api",
  });
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  detailRepository.docs = [];
  previewRepository.docs = [];
  previewRepository.failure = undefined;
  previewRepository.reads.length = 0;
  authenticator.answer = () => ({ kind: "anonymous" });
  rateLimits.refused.clear();
  for (const limitClass of rateLimits.counts.keys()) rateLimits.counts.set(limitClass, 0);
});

describe("GET /v2/notices/share/:code", () => {
  it("serves the notice the code names, exactly as the article's v2 detail serves it", async () => {
    // Arrange
    detailRepository.docs = [notice(1), notice(2, { title: "다른 공지" })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/share/code0001");
    const byArticle = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expectWire(noticeDetailV2, res.body.data);
    expect(res.body.data).toMatchObject({ sourceId: "skku-notice02", articleNo: 1001, title: "공지 1", contentMarkdown: "본문 1", shareUrl: "https://skkuverse.com/p/notices/code0001" });
    expect(res.body).toEqual(byArticle.body);
    expect(res.body.meta).toEqual({ lang: "ko" });
  });

  it("serves the notice's previews and other copies as the article's detail does", async () => {
    // Arrange
    const dupOf = idOf(1);
    const refs = { links: [{ url: "https://forms.gle/a", domain: "forms.gle" }], phones: [], emails: [], version: "refs-3" };
    detailRepository.docs = [notice(1, { refs, dupOf }), notice(2, { sourceId: "skku-notice03", dupOf })];
    previewRepository.docs = [{ _id: "https://forms.gle/a", status: "ok", title: "신청", siteName: "Forms" }];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/share/code0001");

    // Assert
    expect(res.body.data.refs.links).toEqual([{ url: "https://forms.gle/a", domain: "forms.gle", preview: { title: "신청", siteName: "Forms" } }]);
    expect(res.body.data.alsoPostedOn).toEqual([{ sourceId: "skku-notice03", articleNo: 1002, sourceName: "성균관대_통합(입학)", date: "2026-12-10", sourceUrl: "https://www.skku.edu/x/2" }]);
  });

  it.each([
    ["an unknown code", "Zz9-_zZz"],
    ["the code of a soft-deleted notice", "code0002"],
  ])("answers %s 404 with the article route's error", async (_case, code) => {
    // Arrange
    detailRepository.docs = [notice(1), notice(2, { isDeleted: true })];

    // Act
    const res = await request(app.getHttpServer()).get(`/v2/notices/share/${code}`);

    // Assert
    expect(res.status).toBe(404);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "notice not found" } });
  });

  it.each([
    ["seven characters", "code000"],
    ["nine characters", "code00011"],
    ["a character outside the alphabet", "code.001"],
    ["a source id's shape", "skku-notice02"],
  ])("answers a code of %s 400 INVALID_PARAMS, though a stored notice has exactly that code", async (_case, code) => {
    // Arrange
    detailRepository.docs = [notice(1, { shareCode: code })];

    // Act
    const res = await request(app.getHttpServer()).get(`/v2/notices/share/${code}`);

    // Assert
    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({ error: { code: "INVALID_PARAMS", message: "code must be 8 characters from A-Z, a-z, 0-9, _ and -" } });
  });

  it("never reads `share` as a source id: the answer is the code's own, not INVALID_SOURCE_ID", async () => {
    // Arrange
    detailRepository.docs = [notice(1)];

    // Act
    const known = await request(app.getHttpServer()).get("/v2/notices/share/code0001");
    const unknown = await request(app.getHttpServer()).get("/v2/notices/share/Zz9-_zZz");

    // Assert
    expect([known.status, unknown.status]).toEqual([200, 404]);
    expect(unknown.body.error.code).toBe("NOT_FOUND");
  });

  it("sets no Cache-Control and answers a matching If-None-Match with 304", async () => {
    // Arrange
    detailRepository.docs = [notice(1)];

    // Act
    const first = await request(app.getHttpServer()).get("/v2/notices/share/code0001");
    const again = await request(app.getHttpServer()).get("/v2/notices/share/code0001").set("If-None-Match", first.headers.etag as string);

    // Assert
    expect(first.headers["cache-control"]).toBeUndefined();
    expect(first.headers.etag).toMatch(/^W\//);
    expect(again.status).toBe(304);
  });
});

describe("GET /v2/notices/:sourceId/:articleNo/public", () => {
  it("answers full with the article's v2 detail for a notice marked legacyShared", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { legacyShared: true })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001/public");
    const byArticle = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expectWire(noticePublicV2, res.body.data);
    expect(res.body.data).toEqual({ access: "full", notice: byArticle.body.data });
    expect(res.body.meta).toEqual({ lang: "ko" });
  });

  it.each([
    ["marked not legacyShared", { legacyShared: false }],
    ["not marked", {}],
  ])("answers the card, the title and the board page alone, for a notice %s", async (_case, extra) => {
    // Arrange
    detailRepository.docs = [notice(1, extra)];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001/public");

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expectWire(noticePublicV2, res.body.data);
    expect(res.body.data).toEqual({ access: "card", notice: { title: "공지 1", sourceUrl: "https://www.skku.edu/x/1" } });
    expect(JSON.stringify(res.body)).not.toContain("본문");
  });

  it.each([
    ["no such notice", "/v2/notices/skku-notice02/9999/public", 404, "NOT_FOUND", "notice not found"],
    ["a soft-deleted legacyShared notice", "/v2/notices/skku-notice02/1002/public", 404, "NOT_FOUND", "notice not found"],
    ["an unknown source", "/v2/notices/nope/1001/public", 400, "INVALID_SOURCE_ID", "unknown sourceId: nope"],
    ["a non-numeric article", "/v2/notices/skku-notice02/abc/public", 400, "INVALID_PARAMS", "articleNo must be numeric"],
  ])("answers %s with its status, its code and its message", async (_case, url, status, code, message) => {
    // Arrange
    detailRepository.docs = [notice(1), notice(2, { legacyShared: true, isDeleted: true })];

    // Act
    const res = await request(app.getHttpServer()).get(url);

    // Assert
    expect(res.status).toBe(status);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({ error: { code, message } });
  });

  it("sets no Cache-Control and answers a matching If-None-Match with 304", async () => {
    // Arrange
    detailRepository.docs = [notice(1)];

    // Act
    const first = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001/public");
    const again = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001/public").set("If-None-Match", first.headers.etag as string);

    // Assert
    expect(first.headers["cache-control"]).toBeUndefined();
    expect(again.status).toBe(304);
  });
});

describe("the perimeter on the share routes", () => {
  const ROUTES = ["/v2/notices/share/code0001", "/v2/notices/skku-notice02/1001/public"];

  beforeEach(() => {
    detailRepository.docs = [notice(1)];
  });

  it.each(ROUTES)("answers a rejected token on %s 401 AUTH_INVALID before the limiter counts it, and counts a signed-in request once", async (url) => {
    // Arrange
    authenticator.answer = answerByBearer(["bad"]);

    // Act
    const anonymous = await request(app.getHttpServer()).get(url);
    const countedAfterAnonymous = rateLimits.counts.get("notices");
    const rejected = await request(app.getHttpServer()).get(url).set("Authorization", "Bearer bad");
    const signedIn = await request(app.getHttpServer()).get(url).set("Authorization", "Bearer good");

    // Assert
    expect(anonymous.status).toBe(200);
    expect(rejected.status).toBe(401);
    expect(rejected.body).toEqual({ error: { code: "AUTH_INVALID", message: "Invalid auth token" } });
    expect(signedIn.status).toBe(200);
    expect(rateLimits.counts.get("notices")).toBe((countedAfterAnonymous ?? 0) + 1);
  });

  it.each(ROUTES)("counts %s once against the `notices` class and no other, and answers 429 RATE_LIMIT when it is refused", async (url) => {
    // Act
    await request(app.getHttpServer()).get(url);
    const counted = Object.fromEntries(rateLimits.counts);
    rateLimits.refused.add("notices");
    const refused = await request(app.getHttpServer()).get(url);

    // Assert
    expect(counted).toMatchObject({ notices: 1, "notices-overview": 0 });
    expect(refused.status).toBe(429);
    expect(refused.body).toEqual({ error: { code: "RATE_LIMIT", message: "Too many requests" } });
  });

  it.each(ROUTES)("answers CORS for a trusted origin on %s", async (url) => {
    // Act
    const res = await request(app.getHttpServer()).get(url).set("Origin", ALLOWED_ORIGIN);

    // Assert
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
  });
});
