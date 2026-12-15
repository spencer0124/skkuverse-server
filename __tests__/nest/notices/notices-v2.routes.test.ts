/**
 * The v2 notice routes (`/v2/notices/...`): a list item and a detail carry exactly the fields the app reads and
 * nothing the released routes keep for released app versions (no summary, no type filter, no stored evidence, no
 * hashes or edit history), a list item carries the notice's first body image with the page to send as its Referer, the
 * blocks and the schedule are those of the detail the released route serves, the schedule
 * adding every stored place of an entry in `places`, and the perimeter treats the prefix as it treats `/notices`: optional authentication, the `notices` limiter, CORS and no
 * Cache-Control. The released routes keep answering as before.
 *
 * The app boots the notices modules through the production pipeline (buildTestApp). The list and detail
 * repositories and building's two place repositories are typed fakes; the clock is fixed.
 */
import fs from "fs";
import path from "path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ObjectId } from "mongodb";
import request from "supertest";
import { BuildingRepository } from "../../../src/building/building.repository";
import { BuildingPlaceRepository } from "../../../src/building/place/building-place.repository";
import { Clock } from "../../../src/infra/clock";
import { NoticesDetailModule } from "../../../src/notices/detail/notices-detail.module";
import { NoticesDetailRepository } from "../../../src/notices/detail/notices-detail.repository";
import { encodeCursor } from "../../../src/notices/list/notices-list.mapper";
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
import { OriginTrust, RateLimitPolicy, RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeBuildingPlaceRepository } from "../../helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../helpers/fakes/building/building.repository.fake";
import { FakeNoticesDetailRepository } from "../../helpers/fakes/notices/notices-detail.repository.fake";
import { FakeNoticesLinkPreviewsRepository } from "../../helpers/fakes/notices/notices-link-previews.repository.fake";
import { FakeNoticesListRepository } from "../../helpers/fakes/notices/notices-list.repository.fake";
import { FakeOriginTrust } from "../../helpers/fakes/perimeter/origin-trust.fake";
import { FakeRateLimitPolicy } from "../../helpers/fakes/perimeter/rate-limit-policy.fake";
import { FakeRequestAuthenticator, answerByBearer } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

type Stored = Record<string, unknown>;
const BLOCKS = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/notice-blocks.stored.json"), "utf8")) as { brief: Stored; audience: Stored; audience2: Stored; refs: Stored; refs3: Stored };
const SCHEDULE = (JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/notice-schedule.stored.json"), "utf8")) as { schedule: Stored }).schedule;
const NOW = new Date("2026-11-28T03:00:00.000Z");
const fakeClock: Clock = { now: () => NOW };
const EVIDENCE_KEYS = ["quote", "quotes", "line", "purpose", "owner", "title_question", "b3_candidates", "run", "kind", "score", "cites", "questionKey"];
const ALLOWED_ORIGIN = "https://app.example.test";

const listRepository = new FakeNoticesListRepository();
const detailRepository = new FakeNoticesDetailRepository();
const previewRepository = new FakeNoticesLinkPreviewsRepository();
const authenticator = new FakeRequestAuthenticator();
const rateLimits = new FakeRateLimitPolicy();
const originTrust = new FakeOriginTrust();
let app: NestExpressApplication;

const idOf = (n: number): ObjectId => new ObjectId(n.toString(16).padStart(24, "0"));

// WHY: production documents still hold the summary fields the types no longer name, so every notice carries them, and no route serves them.
const STORED_SUMMARY = { summaryAt: new Date("2026-11-02T03:00:00.000Z"), summaryOneLiner: "한 줄 요약", summaryType: "event" };

const notice = (n: number, extra: Partial<NoticeDoc> | Stored = {}): NoticeDoc => Object.assign({
  _id: idOf(n),
  sourceId: "skku-notice02",
  articleNo: 1000 + n,
  title: `공지 ${n}`,
  category: "행사/세미나",
  author: "안찬웅",
  department: "학부통합(학사)",
  date: `2026-11-${String(10 + n).padStart(2, "0")}`,
  views: 40 + n,
  sourceUrl: `https://www.skku.edu/x/${n}`,
  shareCode: `code${String(n).padStart(4, "0")}`,
  attachments: [],
  contentHash: "hash",
  editCount: 0,
  crawledAt: new Date("2026-11-01T03:00:00.000Z"),
}, STORED_SUMMARY, extra);

// WHY: the released detail serves the single place only; `places` is the one key this route adds to its schedule.
const withoutPlaces = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(withoutPlaces) : value !== null && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "places").map(([key, inner]) => [key, withoutPlaces(inner)])) : value;

const keysDeep = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap(keysDeep) : value !== null && typeof value === "object" ? Object.entries(value).flatMap(([key, inner]) => [key, ...keysDeep(inner)]) : [];

beforeAll(async () => {
  originTrust.trusted.add(ALLOWED_ORIGIN);
  app = await buildTestApp({
    imports: [NoticesModule, NoticesListModule, NoticesDetailModule, NoticesV2Module, NoticesV2ListModule, NoticesV2DetailModule],
    overrides: [
      { provide: RequestAuthenticator, useValue: authenticator },
      { provide: RateLimitPolicy, useValue: rateLimits },
      { provide: OriginTrust, useValue: originTrust },
      { provide: NoticesListRepository, useValue: listRepository },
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
  listRepository.docs = [];
  detailRepository.docs = [];
  previewRepository.docs = [];
  previewRepository.failure = undefined;
  previewRepository.reads.length = 0;
  authenticator.answer = () => ({ kind: "anonymous" });
  rateLimits.refused.clear();
  for (const limitClass of rateLimits.counts.keys()) rateLimits.counts.set(limitClass, 0);
});

describe("GET /v2/notices/source/:sourceId", () => {
  it("serves each notice as exactly its source, article, title, list title, department, date, views and first body image, and the page's cursor", async () => {
    // Arrange
    listRepository.docs = [notice(1), notice(2, { department: "", views: undefined })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticeListV2, res.body.data);
    expect(res.body.data).toEqual({
      notices: [
        { sourceId: "skku-notice02", articleNo: 1002, title: "공지 2", listTitle: null, department: null, date: "2026-11-12", views: 0, image: null },
        { sourceId: "skku-notice02", articleNo: 1001, title: "공지 1", listTitle: null, department: "학부통합(학사)", date: "2026-11-11", views: 41, image: null },
      ],
      nextCursor: null,
      hasMore: false,
    });
    expect(res.body.meta).toEqual({ lang: "ko" });
  });

  it("carries none of what the released list item keeps, summary, flags and id included", async () => {
    // Arrange
    listRepository.docs = [notice(1)];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02");

    // Assert
    expect(Object.keys(res.body.data.notices[0] as object).sort()).toEqual(["articleNo", "date", "department", "image", "listTitle", "sourceId", "title", "views"]);
  });

  it("pages by the cursor it hands back, newest first, and says when the list ends", async () => {
    // Arrange
    listRepository.docs = [notice(1), notice(2), notice(3)];

    // Act
    const first = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02?limit=2");
    const second = await request(app.getHttpServer()).get(`/v2/notices/source/skku-notice02?limit=2&cursor=${first.body.data.nextCursor as string}`);

    // Assert
    expect(first.body.data.notices.map((n: { articleNo: number }) => n.articleNo)).toEqual([1003, 1002]);
    expect(first.body.data).toMatchObject({ hasMore: true });
    expect(second.body.data.notices.map((n: { articleNo: number }) => n.articleNo)).toEqual([1001]);
    expect(second.body.data).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("takes a cursor the released list minted, and searches the title", async () => {
    // Arrange
    listRepository.docs = [notice(1, { title: "장학금 안내" }), notice(2), notice(3, { title: "장학 신청" })];
    const cursor = encodeCursor({ d: "2026-11-13", c: "2026-11-01T03:00:00.000Z", i: idOf(3).toHexString() });

    // Act
    const res = await request(app.getHttpServer()).get(`/v2/notices/source/skku-notice02?cursor=${cursor}&q=${encodeURIComponent("장학")}`);

    // Assert
    expect(res.body.data.notices.map((n: { articleNo: number }) => n.articleNo)).toEqual([1001]);
  });

  it("has no type filter: the released route's `type` is ignored, even a bad one", async () => {
    // Arrange
    listRepository.docs = [notice(1, { summaryType: "event" }), notice(2, { summaryType: "informational" })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02?type=bogus");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.notices).toHaveLength(2);
  });

  it.each([
    ["an unknown source", "/v2/notices/source/nope", "INVALID_SOURCE_ID", "unknown sourceId: nope"],
    ["a malformed cursor", "/v2/notices/source/skku-notice02?cursor=!!!", "INVALID_CURSOR", "cursor is malformed"],
  ])("answers %s with 400, its code and its message", async (_case, url, code, message) => {
    // Act
    const res = await request(app.getHttpServer()).get(url);

    // Assert
    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({ error: { code, message } });
  });

  it("is the list, not the detail of a notice numbered `skku-notice02`", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02");

    // Assert
    expect(res.body.data).toHaveProperty("notices");
  });
});

describe("GET /v2/notices/source/:sourceId, the first body image", () => {
  const SITE = "https://www.skku.edu/_attach/image";
  const REFERER = "https://www.skku.edu/x/1";

  const imageOf = async (cleanMarkdown: string | null | undefined): Promise<unknown> => {
    listRepository.docs = [notice(1, cleanMarkdown === undefined ? {} : { cleanMarkdown })];
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02");
    expectWire(noticeListV2, res.body.data);
    return res.body.data.notices[0].image;
  };

  it.each([
    ["a sized image first", `본문\n\n![{600x850}포스터](${SITE}/poster.png)\n끝`, `${SITE}/poster.png`],
    ["an icon, then a real image", `![{w16}](${SITE}/icon.png) 안내 ![{800x600}](${SITE}/real.jpg)`, `${SITE}/real.jpg`],
    ["a height hint alone", `![{h40}배너](${SITE}/banner.png)`, `${SITE}/banner.png`],
    ["no hint", `![](${SITE}/plain.png)`, `${SITE}/plain.png`],
    ["a linked image", `[![](${SITE}/linked.png)](https://www.skku.edu/page)`, `${SITE}/linked.png`],
    ["a data URI, then a real image", `![](data:image/png;base64,iVBORw0KGgo=)\n![](${SITE}/after.png)`, `${SITE}/after.png`],
    ["a plain http URL", "![a](http://www.skku.edu/_attach/image/old.png)", "http://www.skku.edu/_attach/image/old.png"],
    ["a title after the URL", `![a](${SITE}/titled.png "제목")`, `${SITE}/titled.png`],
    // WHY: the pattern reads Markdown text, not blocks, so a fenced example counts; the app's lexer would draw none of it.
    ["an image inside a code fence", `\`\`\`\n![x](${SITE}/fenced.png)\n\`\`\``, `${SITE}/fenced.png`],
  ])("serves %s as the image, with the notice's page as its referer", async (_case, markdown, url) => {
    // Act & Assert
    expect(await imageOf(markdown)).toEqual({ url, referer: REFERER });
  });

  it.each([
    ["a hinted width of 199", `![{199x500}](${SITE}/a.png)\n![](${SITE}/b.png)`, `${SITE}/b.png`],
    ["a hinted width of 200", `![{200x10}](${SITE}/a.png)\n![](${SITE}/b.png)`, `${SITE}/a.png`],
    ["a one-digit width", `![{5x5}](${SITE}/a.png)\n![](${SITE}/b.png)`, `${SITE}/b.png`],
    ["a width-only hint of 199", `![{w199}](${SITE}/a.png)\n![](${SITE}/b.png)`, `${SITE}/b.png`],
    ["a width-only hint of 200", `![{w200}](${SITE}/a.png)\n![](${SITE}/b.png)`, `${SITE}/a.png`],
  ])("takes the icon line at a width of 200, not below: %s", async (_case, markdown, url) => {
    // Act & Assert
    expect(await imageOf(markdown)).toEqual({ url, referer: REFERER });
  });

  it.each([
    ["no image", "공지 본문입니다.\n\n[첨부](https://www.skku.edu/a.png)"],
    ["a data URI only", "![](data:image/png;base64,iVBORw0KGgo=)"],
    ["a relative URL only", "![](/_attach/image/a.png)"],
    ["an icon only", `![{w16}](${SITE}/icon.png)`],
    ["an empty body", ""],
    ["no body stored", null],
    ["no body field", undefined],
  ])("serves null for %s", async (_case, markdown) => {
    // Act & Assert
    expect(await imageOf(markdown)).toBeNull();
  });

  it("serves each notice its own image and its own page, on a list of several sources too", async () => {
    // Arrange
    listRepository.docs = [
      notice(1, { sourceId: "skku-notice06", cleanMarkdown: `![](${SITE}/one.png)` }),
      notice(2, { cleanMarkdown: `![](${SITE}/two.png)` }),
      notice(3, { cleanMarkdown: "본문" }),
    ];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices?sourceIds=skku-notice02,skku-notice06");

    // Assert
    expectWire(noticeListV2, res.body.data);
    expect(res.body.data.notices.map((n: { articleNo: number; image: unknown }) => [n.articleNo, n.image])).toEqual([
      [1003, null],
      [1002, { url: `${SITE}/two.png`, referer: "https://www.skku.edu/x/2" }],
      [1001, { url: `${SITE}/one.png`, referer: "https://www.skku.edu/x/1" }],
    ]);
  });
});

describe("GET /v2/notices, the list title", () => {
  const STORED = {
    text: "장학생 선발 안내",
    reason: null,
    segments: [{ text: "2027년도 두산연강재단 ", role: "drop" }, { text: "장학생 선발 안내", role: "keep" }],
    version: "listTitle-1",
    run: { model: "claude-test" },
  };

  const listTitleOf = async (extra: Stored): Promise<unknown> => {
    listRepository.docs = [notice(1, extra)];
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02");
    expectWire(noticeListV2, res.body.data);
    return res.body.data.notices[0].listTitle;
  };

  it("serves the text of a stored list title of the current version, and none of its segments, reason or run", async () => {
    // Arrange
    listRepository.docs = [notice(1, { listTitle: STORED })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02");

    // Assert
    expectWire(noticeListV2, res.body.data);
    expect(res.body.data.notices[0].listTitle).toBe("장학생 선발 안내");
    expect(JSON.stringify(res.body.data)).not.toContain("segments");
  });

  it.each([
    ["none stored", {}],
    ["a null text", { listTitle: { ...STORED, text: null, reason: "no_hangul" } }],
    ["an empty text", { listTitle: { ...STORED, text: "" } }],
    ["another version", { listTitle: { ...STORED, version: "listTitle-2" } }],
    ["a stored value that is no list title", { listTitle: "장학생 선발 안내" }],
  ])("serves null for %s, so the app shows the title", async (_case, extra) => {
    // Act & Assert
    expect(await listTitleOf(extra)).toBeNull();
  });

  it("serves each notice its own list title on a list of several sources, and on a search", async () => {
    // Arrange
    listRepository.docs = [
      notice(1, { sourceId: "skku-notice06", title: "장학 일정", listTitle: { ...STORED, text: "장학 일정 첫째" } }),
      notice(2, { title: "장학 신청", listTitle: { ...STORED, text: "장학 신청 둘째" } }),
      notice(3, { title: "수강 안내" }),
    ];

    // Act
    const merged = await request(app.getHttpServer()).get("/v2/notices?sourceIds=skku-notice02,skku-notice06");
    const searched = await request(app.getHttpServer()).get(`/v2/notices/source/skku-notice02?q=${encodeURIComponent("장학")}`);

    // Assert
    expectWire(noticeListV2, merged.body.data);
    expect(merged.body.data.notices.map((n: { articleNo: number; listTitle: unknown }) => [n.articleNo, n.listTitle])).toEqual([
      [1003, null],
      [1002, "장학 신청 둘째"],
      [1001, "장학 일정 첫째"],
    ]);
    expect(searched.body.data.notices.map((n: { articleNo: number; listTitle: unknown }) => [n.articleNo, n.listTitle])).toEqual([[1002, "장학 신청 둘째"]]);
  });

  it("serves the list title of the copy a board's list shows, when the board posted the notice twice", async () => {
    // Arrange
    const dupOf = idOf(1);
    listRepository.docs = [
      notice(1, { dupOf, listTitle: { ...STORED, text: "첫 게시" } }),
      notice(2, { dupOf, listTitle: { ...STORED, text: "다시 게시" } }),
    ];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/source/skku-notice02");

    // Assert
    expectWire(noticeListV2, res.body.data);
    expect(res.body.data.notices.map((n: { articleNo: number; listTitle: unknown }) => [n.articleNo, n.listTitle])).toEqual([[1002, "다시 게시"]]);
  });
});

describe("GET /v2/notices?sourceIds=", () => {
  it("merges the named sources, each article once, in the same item shape", async () => {
    // Arrange
    const copyOf = idOf(2);
    listRepository.docs = [
      notice(1, { sourceId: "skku-notice06" }),
      notice(2),
      notice(3, { sourceId: "skku-notice06", articleNo: 2003, dupOf: copyOf, date: "2026-11-12" }),
    ];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices?sourceIds=skku-notice02,skku-notice06");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticeListV2, res.body.data);
    expect(res.body.data.notices.map((n: { sourceId: string; articleNo: number }) => `${n.sourceId}/${n.articleNo}`)).toEqual(["skku-notice06/2003", "skku-notice06/1001"]);
  });

  it.each([
    ["no sourceIds", "/v2/notices", "INVALID_PARAMS", "sourceIds: 1-20 comma-separated source IDs required"],
    ["a repeated sourceIds", "/v2/notices?sourceIds=skku-notice02&sourceIds=skku-notice06", "INVALID_PARAMS", "sourceIds: 1-20 comma-separated source IDs required"],
    ["an unknown source", "/v2/notices?sourceIds=skku-notice02,nope", "INVALID_SOURCE_ID", "unknown sourceId: nope"],
    ["a malformed cursor", "/v2/notices?sourceIds=skku-notice02&cursor=!!!", "INVALID_CURSOR", "cursor is malformed"],
  ])("answers %s with 400, its code and its message", async (_case, url, code, message) => {
    // Act
    const res = await request(app.getHttpServer()).get(url);

    // Assert
    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({ error: { code, message } });
  });
});

describe("GET /v2/notices/:sourceId/:articleNo", () => {
  it("serves exactly the fields the detail screen reads, the blocks and the schedule as the released detail serves them, the schedule with places too, each link with a preview slot", async () => {
    // Arrange
    detailRepository.docs = [
      notice(1, {
        cleanMarkdown: "본문",
        attachments: [{ name: "안내.pdf", url: "https://www.skku.edu/a.pdf", referer: "https://www.skku.edu/x/1" }],
        editCount: 2,
        editHistory: [{ detectedAt: new Date("2026-11-05T00:00:00.000Z"), oldHash: "a", newHash: "b", contentChanged: true }],
        brief: BLOCKS.brief,
        audience: BLOCKS.audience,
        refs: BLOCKS.refs,
        schedule: SCHEDULE,
      }),
    ];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");
    const released = await request(app.getHttpServer()).get("/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticeDetailV2, res.body.data);
    expect(Object.keys(res.body.data as object).sort()).toEqual([
      "alsoPostedOn", "articleNo", "attachments", "audience", "brief", "contentMarkdown", "date", "department", "isEdited", "refs", "schedule", "shareUrl", "sourceId", "sourceUrl", "title", "views",
    ]);
    expect(res.body.data).toMatchObject({
      sourceId: "skku-notice02",
      articleNo: 1001,
      title: "공지 1",
      department: "학부통합(학사)",
      date: "2026-11-11",
      views: 41,
      sourceUrl: "https://www.skku.edu/x/1",
      isEdited: true,
      contentMarkdown: "본문",
      attachments: [{ name: "안내.pdf", url: "https://www.skku.edu/a.pdf" }],
      shareUrl: "https://skkuverse.com/p/notices/code0001",
    });
    for (const block of ["brief", "audience", "schedule"]) {
      expect(res.body.data[block]).not.toBeNull();
      expect(block === "schedule" ? withoutPlaces(res.body.data.schedule) : res.body.data[block]).toEqual(released.body.data[block]);
    }
    expect(res.body.data.refs).toEqual({ ...released.body.data.refs, links: released.body.data.refs.links.map((link: object) => ({ ...link, preview: null })) });
    expect(EVIDENCE_KEYS.filter((key) => keysDeep(res.body.data).includes(key))).toEqual([]);
  });

  it("serves every place of a schedule item in places and the first as place, where the released route serves place alone", async () => {
    // Arrange
    const places = [{ text: "경영관 1층 로비", id: "building:hssc:133", campus: "hssc" }, { text: "국회도서관 대강당", reason: "offcampus" }];
    const items = [
      { id: "0a1b2c3d", title: "설명회", status: "scheduled", start: { date: "2026-11-10", time: "14:00" }, places, evidence: [] },
      { id: "1b2c3d4e", title: "마감", status: "scheduled", end: { date: "2026-11-12" }, evidence: [] },
    ];
    detailRepository.docs = [notice(1, { schedule: { ...SCHEDULE, items } })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");
    const released = await request(app.getHttpServer()).get("/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticeDetailV2, res.body.data);
    expect(res.body.data.schedule.map((item: Stored) => [item.place, item.places])).toEqual([
      [{ text: "경영관 1층 로비", name: null, mapTarget: null }, [{ text: "경영관 1층 로비", name: null, mapTarget: null }, { text: "국회도서관 대강당", name: null, mapTarget: null }]],
      [undefined, undefined],
    ]);
    expect(released.body.data.schedule.map((item: Stored) => [item.place, "places" in item])).toEqual([[{ text: "경영관 1층 로비", name: null, mapTarget: null }, false], [undefined, false]]);
  });

  it("serves an audience-2 block without the levels it excludes, on this route and the released one, and null when only a level is excluded", async () => {
    // Arrange
    const onlyExcluded = { level: { include: [], exclude: [{ value: "undergrad", quote: "q" }] }, status: { include: [], exclude: [] }, version: "audience-2" };
    detailRepository.docs = [notice(1, { audience: BLOCKS.audience2 }), notice(2, { audience: onlyExcluded })];

    // Act
    const [second, empty, releasedSecond] = await Promise.all([
      request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001"),
      request(app.getHttpServer()).get("/v2/notices/skku-notice02/1002"),
      request(app.getHttpServer()).get("/notices/skku-notice02/1001"),
    ]);

    // Assert
    expectWire(noticeDetailV2, second.body.data);
    expect(second.body.data.audience).toEqual({ level: { include: ["grad"] }, status: { include: ["enrolled"], exclude: ["leave"] }, version: "audience-2" });
    expect(releasedSecond.body.data.audience).toEqual(second.body.data.audience);
    expect(empty.body.data.audience).toBeNull();
  });

  it("serves a refs-2 and a refs-3 block alike, each link as stored", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { refs: BLOCKS.refs }), notice(2, { refs: BLOCKS.refs3 })];

    // Act
    const [two, three] = await Promise.all([request(app.getHttpServer()).get("/notices/skku-notice02/1001"), request(app.getHttpServer()).get("/notices/skku-notice02/1002")]);
    const [v2Two, v2Three] = await Promise.all([request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001"), request(app.getHttpServer()).get("/v2/notices/skku-notice02/1002")]);

    // Assert
    expect(two.body.data.refs).toMatchObject({ version: "refs-2", links: [{ url: "www.example-department.skku.edu/apply", domain: "example-department.skku.edu" }] });
    expect(three.body.data.refs).toMatchObject({ version: "refs-3", links: [{ url: "https://www.example-department.skku.edu/apply" }, { url: "https://forms.gle/MPL67yBXabiokje77" }] });
    expect(v2Two.body.data.refs.links.map((link: { url: string }) => link.url)).toEqual(two.body.data.refs.links.map((link: { url: string }) => link.url));
    expect(v2Three.body.data.refs.links.map((link: { url: string }) => link.url)).toEqual(three.body.data.refs.links.map((link: { url: string }) => link.url));
  });

  it("serves a notice that stores nothing extra with null blocks, no body, no attachments and isEdited false", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { department: null, views: undefined })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticeDetailV2, res.body.data);
    expect(res.body.data).toEqual({
      sourceId: "skku-notice02",
      articleNo: 1001,
      title: "공지 1",
      department: null,
      date: "2026-11-11",
      views: 0,
      sourceUrl: "https://www.skku.edu/x/1",
      isEdited: false,
      contentMarkdown: null,
      attachments: [],
      schedule: null,
      brief: null,
      audience: null,
      refs: null,
      alsoPostedOn: [],
      shareUrl: "https://skkuverse.com/p/notices/code0001",
    });
  });

  it("fails the request when the stored notice has no share code, never serving a link to undefined", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { shareCode: undefined })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain("undefined");
    expect(res.body).not.toHaveProperty("data");
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
  });

  it("names the other undeleted copies of the notice's cluster by source and article, and an empty list for a notice alone", async () => {
    // Arrange
    const dupOf = idOf(1);
    detailRepository.docs = [
      notice(1, { dupOf, sourceId: "skku-notice02" }),
      notice(2, { dupOf, sourceId: "skku-main" }),
      notice(3, { dupOf, sourceId: "skku-notice03" }),
      notice(4, { dupOf, sourceId: "skku-notice04", isDeleted: true }),
      notice(5, { sourceId: "skku-notice05" }),
    ];

    // Act
    const first = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");
    const second = await request(app.getHttpServer()).get("/v2/notices/skku-main/1002");
    const alone = await request(app.getHttpServer()).get("/v2/notices/skku-notice05/1005");

    // Assert
    expectWire(noticeDetailV2, first.body.data);
    expect(first.body.data.alsoPostedOn).toEqual([
      { sourceId: "skku-main", articleNo: 1002, sourceName: "학부통합(학사)", date: "2026-11-12", sourceUrl: "https://www.skku.edu/x/2" },
      { sourceId: "skku-notice03", articleNo: 1003, sourceName: "성균관대_통합(입학)", date: "2026-11-13", sourceUrl: "https://www.skku.edu/x/3" },
    ]);
    expect(second.body.data.alsoPostedOn).toEqual([
      { sourceId: "skku-notice02", articleNo: 1001, sourceName: "성균관대_통합(학사)", date: "2026-11-11", sourceUrl: "https://www.skku.edu/x/1" },
      { sourceId: "skku-notice03", articleNo: 1003, sourceName: "성균관대_통합(입학)", date: "2026-11-13", sourceUrl: "https://www.skku.edu/x/3" },
    ]);
    expect(alone.body.data.alsoPostedOn).toEqual([]);
  });

  it("leaves the released detail as it was: it names no other copy", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { dupOf: idOf(1) }), notice(2, { dupOf: idOf(1), sourceId: "skku-main" })];

    // Act
    const released = await request(app.getHttpServer()).get("/notices/skku-notice02/1001");

    // Assert
    expect(released.body.data).not.toHaveProperty("alsoPostedOn");
  });

  it("serves null for a block that fails its schema, never the stored evidence", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { brief: { version: "brief-1", bullets: [{ text: "x", quote: "q" }] }, refs: { links: [{ url: "u" }], version: "refs-2" } })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect([res.body.data.brief, res.body.data.refs]).toEqual([null, null]);
  });

  it.each([
    ["no such notice", "/v2/notices/skku-notice02/9999", 404, "NOT_FOUND", "notice not found"],
    ["an unknown source", "/v2/notices/nope/1001", 400, "INVALID_SOURCE_ID", "unknown sourceId: nope"],
    ["a non-numeric article", "/v2/notices/skku-notice02/abc", 400, "INVALID_PARAMS", "articleNo must be numeric"],
  ])("answers %s with %i, its code and its message", async (_case, url, status, code, message) => {
    // Arrange
    detailRepository.docs = [notice(1)];

    // Act
    const res = await request(app.getHttpServer()).get(url);

    // Assert
    expect(res.status).toBe(status);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.body).toEqual({ error: { code, message } });
  });

  it("answers a soft-deleted notice 404", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { isDeleted: true })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(404);
  });

  it("sets no Cache-Control and answers a matching If-None-Match with 304, as the released detail does", async () => {
    // Arrange
    detailRepository.docs = [notice(1)];

    // Act
    const first = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");
    const again = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001").set("If-None-Match", first.headers.etag as string);

    // Assert
    expect(first.headers["cache-control"]).toBeUndefined();
    expect(first.headers.etag).toMatch(/^W\//);
    expect(again.status).toBe(304);
  });
});

describe("GET /v2/notices/:sourceId/:articleNo, the previews of the refs' links", () => {
  const FORMS = "https://forms.gle/MPL67yBXabiokje77";
  const SITE = "https://www.example-department.skku.edu/apply";

  beforeEach(() => {
    detailRepository.docs = [notice(1, { refs: BLOCKS.refs3 })];
  });

  it("serves each link with its preview only when the crawler read the page, and null for a generic, failed or unknown link", async () => {
    // Arrange
    previewRepository.docs = [
      { _id: FORMS, status: "ok", title: "오키나와 비교 인문 기행 참가 신청", siteName: "Google Forms" },
      { _id: SITE, status: "generic", title: "성균관대학교" },
      { _id: "https://other.example/x", status: "ok", title: "not on this notice" },
    ];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticeDetailV2, res.body.data);
    expect(res.body.data.refs.links).toEqual([
      { url: SITE, domain: "example-department.skku.edu", preview: null },
      { url: FORMS, domain: "forms.gle", preview: { title: "오키나와 비교 인문 기행 참가 신청", siteName: "Google Forms" } },
    ]);
    expect(res.body.data.refs).toMatchObject({ phones: [{ value: "02-740-1722" }], emails: [{ value: "grad@example.skku.edu" }], version: "refs-3" });
  });

  it("serves a failed link as null too, and a preview with no site name as null for it", async () => {
    // Arrange
    previewRepository.docs = [
      { _id: SITE, status: "failed", title: null, siteName: null },
      { _id: FORMS, status: "ok", title: "신청" },
    ];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.body.data.refs.links.map((link: { preview: unknown }) => link.preview)).toEqual([null, { title: "신청", siteName: null }]);
  });

  it("reads the previews once per request, by the links' URLs, and not at all for a notice with no refs", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { refs: BLOCKS.refs3 }), notice(2)];

    // Act
    await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");
    const withoutRefs = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1002");

    // Assert
    expect(previewRepository.reads).toEqual([[SITE, FORMS]]);
    expect(withoutRefs.body.data.refs).toBeNull();
  });

  it("still answers the detail, with a null preview on every link, when the preview read fails", async () => {
    // Arrange
    previewRepository.failure = new Error("mongo down");

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.refs.links.map((link: { preview: unknown }) => link.preview)).toEqual([null, null]);
  });

  it("is a v2 field only: the released detail's links carry no preview and read none", async () => {
    // Arrange
    previewRepository.docs = [{ _id: FORMS, status: "ok", title: "신청", siteName: "Forms" }];

    // Act
    const res = await request(app.getHttpServer()).get("/notices/skku-notice02/1001");

    // Assert
    expect(res.body.data.refs.links).toEqual([
      { url: SITE, domain: "example-department.skku.edu" },
      { url: FORMS, domain: "forms.gle" },
    ]);
    expect(previewRepository.reads).toEqual([]);
  });
});

describe("GET /v2/notices/:sourceId/:articleNo/schedule.ics", () => {
  it("serves the exportable items as text/calendar, outside the JSON envelope, byte for byte what the released path serves", async () => {
    // Arrange
    detailRepository.docs = [notice(1, { schedule: SCHEDULE, dupOf: new ObjectId("6a5ed9e520097db8672d2097") })];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001/schedule.ics");
    const released = await request(app.getHttpServer()).get("/notices/skku-notice02/1001/schedule.ics");

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(res.text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(res.text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(res.text.match(/^UID:.*$/gm)).toEqual([
      "UID:6a5ed9e520097db8672d2097-1a2b3c4d@skkuverse",
      "UID:6a5ed9e520097db8672d2097-6f708192@skkuverse",
      "UID:6a5ed9e520097db8672d2097-2b3c4d5e@skkuverse",
      "UID:6a5ed9e520097db8672d2097-5e6f7081@skkuverse",
    ]);
    expect(res.text).toContain("DTSTAMP:20261128T030000Z\r\n");
    expect(res.text).toBe(released.text);
  });

  it.each([
    ["no schedule", [notice(1)]],
    ["only an item dated by a range of days", [notice(1, { schedule: { ...SCHEDULE, items: [(SCHEDULE as { items: Stored[] }).items[4]] } })]],
    ["no notice", []],
  ])("answers 404 NOT_FOUND for %s", async (_case, docs) => {
    // Arrange
    detailRepository.docs = docs;

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/skku-notice02/1001/schedule.ics");

    // Assert
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "notice has no calendar events" } });
    expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
  });

  it("answers 400 INVALID_SOURCE_ID for an unknown source", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/nope/1001/schedule.ics");

    // Assert
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: "INVALID_SOURCE_ID", message: "unknown sourceId: nope" } });
    expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
  });
});

describe("the released routes beside the v2 ones", () => {
  it("still serve the views and the edit info on the detail and the list item, with a null summary", async () => {
    // Arrange
    listRepository.docs = [notice(1, { editCount: 1 })];
    detailRepository.docs = [notice(1, { editCount: 1, editHistory: [] })];

    // Act
    const list = await request(app.getHttpServer()).get("/notices/source/skku-notice02");
    const detail = await request(app.getHttpServer()).get("/notices/skku-notice02/1001");

    // Assert
    expect(list.body.data.notices[0]).toMatchObject({ id: idOf(1).toHexString(), views: 41, hasContent: true, isEdited: true, summary: null });
    expect(detail.body.data).toMatchObject({ id: idOf(1).toHexString(), views: 41, summary: null, editInfo: { count: 1 } });
  });

  it("serve no image on the list item, whatever the body holds", async () => {
    // Arrange
    listRepository.docs = [notice(1, { cleanMarkdown: "![](https://www.skku.edu/_attach/image/a.png)" })];

    // Act
    const list = await request(app.getHttpServer()).get("/notices/source/skku-notice02");

    // Assert
    expect(Object.keys(list.body.data.notices[0] as object)).not.toEqual(expect.arrayContaining(["image"]));
    expect(JSON.stringify(list.body.data)).not.toContain("a.png");
  });

  it("keep the tabs and the overview to themselves: neither answers under the v2 prefix", async () => {
    // Act
    const [tabs, overview] = await Promise.all([
      request(app.getHttpServer()).get("/v2/notices/tabs"),
      request(app.getHttpServer()).get("/v2/notices/overview?q=x&sourceIds=skku-notice02"),
    ]);

    // Assert
    expect([tabs.status, overview.status]).toEqual([404, 404]);
  });
});

describe("the perimeter on /v2/notices", () => {
  const ROUTES = ["/v2/notices/source/skku-notice02", "/v2/notices?sourceIds=skku-notice02", "/v2/notices/skku-notice02/1001"];

  beforeEach(() => {
    listRepository.docs = [notice(1)];
    detailRepository.docs = [notice(1)];
  });

  it.each(ROUTES)("serves %s with no token, and answers a rejected token 401 AUTH_INVALID before the limiter counts it", async (url) => {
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
    expect(rateLimits.principals.at(-1)).toEqual({ limitClass: "notices", principal: { kind: "user", uid: "uid-good", signInProvider: "anonymous", emailDomain: null } });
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
