/**
 * `GET /v2/notices/places`: a day's notice schedule entries grouped by the campus building their places stand in, for the
 * app's map tab. An entry is any stored item or part that touches the date, with the whole occurrence that touches it;
 * it is listed once under each building one of its places opens on the campus map, with only its places there, in the
 * notice's order. A place with no stored id, off campus or with an id building names no sheet for is left out, and an
 * entry left with none is too. A notice posted on several boards shows once, as its earliest copy. Buildings come by
 * item count, then name; items by where they sit in the day. The date defaults to today in Asia/Seoul, a bad one is a
 * 400, and the answer is `private` for five minutes and names the request's language.
 *
 * The app boots the v2 notices modules through the production pipeline (buildTestApp). The placed-notices repository
 * and building's two place repositories are typed fakes; the clock is fixed at 01:30 KST on 2026-12-01, which is still
 * 2026-11-30 in UTC.
 */
import type { NestExpressApplication } from "@nestjs/platform-express";
import { ObjectId } from "mongodb";
import request from "supertest";
import { BuildingRepository } from "../../../src/building/building.repository";
import type { BuildNo, SpaceCd } from "../../../src/building/building.types";
import { BuildingPlaceRepository } from "../../../src/building/place/building-place.repository";
import { Clock } from "../../../src/infra/clock";
import type { NoticeDoc } from "../../../src/notices/notices.document";
import { NoticesV2Module } from "../../../src/notices/v2/notices-v2.module";
import { NoticesV2PlacesModule } from "../../../src/notices/v2/places/notices-v2-places.module";
import { NoticesV2PlacesRepository } from "../../../src/notices/v2/places/notices-v2-places.repository";
import { noticePlacesDay } from "../../../src/notices/v2/places/notices-v2-places.wire";
import { RequestAuthenticator } from "../../../src/perimeter/perimeter.ports";
import { storedBuilding } from "../../helpers/building/buildings";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeBuildingPlaceRepository } from "../../helpers/fakes/building/building-place.repository.fake";
import { FakeBuildingRepository } from "../../helpers/fakes/building/building.repository.fake";
import { FakeNoticesV2PlacesRepository } from "../../helpers/fakes/notices/notices-v2-places.repository.fake";
import { FakeRequestAuthenticator } from "../../helpers/fakes/perimeter/request-authenticator.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

type Stored = Record<string, unknown>;

const NOW = new Date("2026-11-30T16:30:00.000Z");
const fakeClock: Clock = { now: () => NOW };

const placesRepository = new FakeNoticesV2PlacesRepository();
const buildingRepository = new FakeBuildingRepository();
const placeRepository = new FakeBuildingPlaceRepository();
let app: NestExpressApplication;

const at = (date: string, time?: string) => (time === undefined ? { date } : { date, time });
const pinned = (text: string, id: string) => ({ text, id, campus: id.split(":")[1] });
const entry = (id: string, title: string, extra: Stored): Stored => ({ id, title, status: "scheduled", evidence: [], ...extra });
const RUN = { usd: 0, ms: 0, model: "m", prompt: "p", repaired: false, warnings: [], unplaced: [], missed: [], decided: {}, missing: [], failures: 0, nextTry: null };

const notice = (n: number, items: Stored[], extra: Partial<NoticeDoc> = {}): NoticeDoc => ({
  _id: new ObjectId(n.toString(16).padStart(24, "0")),
  sourceId: "skku-notice02",
  articleNo: 1000 + n,
  title: `공지 ${n}`,
  department: "학생지원팀",
  date: "2026-11-20",
  crawledAt: new Date("2026-11-20T03:00:00.000Z"),
  sourceUrl: `https://www.skku.edu/x/${n}`,
  schedule: { version: "schedule-2", items, run: RUN },
  ...extra,
});

const BUSINESS = { skkuId: 12, name: "경영관", code: "33", campus: "hssc" };
const LIBRARY = { skkuId: 27, name: "삼성학술정보관", code: "48", campus: "nsc" };
const LAW = { skkuId: 3, name: "법학관", code: "2", campus: "hssc" };
const SQUARE = { skkuId: 64, name: "금잔디광장", code: null, campus: "hssc" };

const place = (text: string, name: string, skkuId: number, spaceCd: string | null) => ({ text, name, mapTarget: { skkuId, spaceCd } });

// WHY: one notice per behavior, all touching 2026-12-01: a room in each of two buildings, two rooms in one, a deadline,
// a span of days on a facility, a weekly series, the single `place` stored before `places`, places with no sheet, and a copy.
const FAIR = notice(1, [entry("i1", "채용설명회", { status: "rescheduled", start: at("2026-12-01", "14:00"), end: at("2026-12-01", "16:00"), places: [pinned("경영관 33B101호", "space:hssc:33B101"), pinned("자과캠 오디토리움", "space:nsc:48B108")] })], { sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: "경력개발팀" });
const CAMP = notice(2, [entry("i2", "겨울 진로 캠프", { start: at("2026-12-01", "10:00"), end: at("2026-12-01", "17:00"), places: [pinned("경영관 33101호", "space:hssc:33101"), pinned("경영관 33102호", "space:hssc:33102")] })]);
const REPORT = notice(3, [entry("i1", "심사결과 보고서 제출 마감", { end: at("2026-12-01", "17:00"), places: [pinned("법학관 1층 행정실", "building:hssc:102")] })], { department: "" });
const EXHIBITION = notice(4, [entry("i1", "졸업작품전", { start: at("2026-11-28"), end: at("2026-12-04"), places: [pinned("금잔디광장", "facility:hssc:geumjandi-square")] })]);
const LAB = notice(5, [entry("i1", "실습", { start: at("2026-11-03", "09:00"), end: at("2026-11-03", "10:00"), rrule: { freq: "weekly", byDay: ["TU"], until: "2026-12-15" }, places: [pinned("경영관", "building:hssc:133")] })]);
const LECTURE = notice(6, [entry("i1", "LLM 특강", { status: "tentative", start: at("2026-12-01", "18:30"), end: at("2026-12-01", "20:30"), place: pinned("삼성학술정보관 세미나실", "building:nsc:248") })]);
const NOWHERE = notice(7, [
  entry("i1", "국회 견학", { start: at("2026-12-01", "13:00"), places: [{ text: "국회도서관", reason: "offcampus" }, pinned("없는 건물", "building:hssc:999")] }),
  entry("i2", "온라인 설명회", { start: at("2026-12-01", "15:00"), places: [{ text: "Zoom", reason: "online" }] }),
]);
const FAIR_COPY = notice(8, FAIR.schedule ? (FAIR.schedule as { items: Stored[] }).items : [], { sourceId: "skku-main", articleNo: 142201, title: "채용설명회 안내", department: "학부통합(학사)", dupOf: FAIR._id });

const DAY = {
  date: "2026-12-01",
  buildings: [
    {
      building: BUSINESS,
      items: [
        { notice: { sourceId: "skku-notice02", articleNo: 1005, title: "공지 5", department: "학생지원팀" }, itemId: "i1", title: "실습", status: "scheduled", start: at("2026-12-01", "09:00"), end: at("2026-12-01", "10:00"), places: [place("경영관", "경영관 33", 12, null)] },
        {
          notice: { sourceId: "skku-notice02", articleNo: 1002, title: "공지 2", department: "학생지원팀" },
          itemId: "i2",
          title: "겨울 진로 캠프",
          status: "scheduled",
          start: at("2026-12-01", "10:00"),
          end: at("2026-12-01", "17:00"),
          places: [place("경영관 33101호", "경영관 33101", 12, "33101"), place("경영관 33102호", "경영관 33102", 12, "33102")],
        },
        { notice: { sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: "경력개발팀" }, itemId: "i1", title: "채용설명회", status: "rescheduled", start: at("2026-12-01", "14:00"), end: at("2026-12-01", "16:00"), places: [place("경영관 33B101호", "경영관 33B101", 12, "33B101")] },
      ],
    },
    {
      building: LIBRARY,
      items: [
        { notice: { sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: "경력개발팀" }, itemId: "i1", title: "채용설명회", status: "rescheduled", start: at("2026-12-01", "14:00"), end: at("2026-12-01", "16:00"), places: [place("자과캠 오디토리움", "삼성학술정보관 48B108", 27, "48B108")] },
        { notice: { sourceId: "skku-notice02", articleNo: 1006, title: "공지 6", department: "학생지원팀" }, itemId: "i1", title: "LLM 특강", status: "tentative", start: at("2026-12-01", "18:30"), end: at("2026-12-01", "20:30"), places: [place("삼성학술정보관 세미나실", "삼성학술정보관 48", 27, null)] },
      ],
    },
    {
      building: SQUARE,
      items: [{ notice: { sourceId: "skku-notice02", articleNo: 1004, title: "공지 4", department: "학생지원팀" }, itemId: "i1", title: "졸업작품전", status: "scheduled", start: at("2026-11-28"), end: at("2026-12-04"), places: [{ text: "금잔디광장", name: "금잔디광장", mapTarget: { skkuId: 64, spaceCd: null } }] }],
    },
    {
      building: LAW,
      items: [{ notice: { sourceId: "skku-notice02", articleNo: 1003, title: "공지 3", department: null }, itemId: "i1", title: "심사결과 보고서 제출 마감", status: "scheduled", end: at("2026-12-01", "17:00"), places: [place("법학관 1층 행정실", "법학관 2", 3, null)] }],
    },
  ],
};

beforeAll(async () => {
  buildingRepository.buildings = [
    storedBuilding({ _id: 3, buildNo: "102", campus: "hssc", name: { ko: "법학관", en: "" } }),
    storedBuilding({ _id: 12, buildNo: "133", campus: "hssc", name: { ko: "경영관", en: "" } }),
    storedBuilding({ _id: 27, buildNo: "248", campus: "nsc", name: { ko: "삼성학술정보관", en: "" } }),
    storedBuilding({ _id: 64, buildNo: null, campus: "hssc", name: { ko: "금잔디광장", en: "" }, type: "facility" }),
  ];
  const space = (spaceCd: string, buildNo: string, campus: "hssc" | "nsc", buildingName: string) => ({ spaceCd: spaceCd as SpaceCd, buildNo: buildNo as BuildNo, campus, floor: { ko: "1층", en: "" }, name: { ko: "강의실", en: "" }, buildingName: { ko: buildingName, en: "" }, conspaceCd: null });
  placeRepository.spaces = [space("33B101", "133", "hssc", "경영관"), space("33101", "133", "hssc", "경영관"), space("33102", "133", "hssc", "경영관"), space("48B108", "248", "nsc", "삼성학술정보관")];
  app = await buildTestApp({
    imports: [NoticesV2Module, NoticesV2PlacesModule],
    overrides: [
      { provide: RequestAuthenticator, useValue: new FakeRequestAuthenticator() },
      { provide: NoticesV2PlacesRepository, useValue: placesRepository },
      { provide: BuildingRepository, useValue: buildingRepository },
      { provide: BuildingPlaceRepository, useValue: placeRepository },
      { provide: Clock, useValue: fakeClock },
    ],
    role: "api",
  });
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  placesRepository.docs = [FAIR, CAMP, REPORT, EXHIBITION, LAB, LECTURE, NOWHERE, FAIR_COPY];
  buildingRepository.failWith = null;
});

describe("GET /v2/notices/places", () => {
  it("groups the day's entries by building, an entry in two buildings under both, by item count then name, items by where they sit in the day", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?date=2026-12-01");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticePlacesDay, res.body.data);
    expect(res.body.data).toEqual(DAY);
  });

  it("is private for five minutes and names the request's language", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?date=2026-12-01").set("Accept-Language", "en");

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
    expect(res.body.meta).toEqual({ lang: "en" });
  });

  it("answers today in Asia/Seoul when no date is given, not the UTC date", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.date).toBe("2026-12-01");
    expect(res.body.data.date).not.toBe("2026-11-30");
    expect(res.body.data).toEqual(DAY);
  });

  it("shows a series on its rule days only, and a span of days through its last day with its whole range", async () => {
    // Act
    const tuesday = await request(app.getHttpServer()).get("/v2/notices/places?date=2026-12-08");
    const wednesday = await request(app.getHttpServer()).get("/v2/notices/places?date=2026-12-02");

    // Assert
    expect(tuesday.body.data.buildings.map(({ building, items }: Stored & { items: Stored[] }) => [(building as Stored).name, items.map((item) => [item.title, item.start, item.end])])).toEqual([
      ["경영관", [["실습", at("2026-12-08", "09:00"), at("2026-12-08", "10:00")]]],
    ]);
    expect(wednesday.body.data.buildings.map(({ building, items }: Stored & { items: Stored[] }) => [(building as Stored).name, items.map((item) => [item.title, item.start, item.end])])).toEqual([
      ["금잔디광장", [["졸업작품전", at("2026-11-28"), at("2026-12-04")]]],
    ]);
  });

  it("answers no building for a day with no entry", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?date=2027-06-01");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticePlacesDay, res.body.data);
    expect(res.body.data).toEqual({ date: "2027-06-01", buildings: [] });
  });

  it("shows a notice posted on several boards once, as its earliest copy, and its later copy when that one is gone", async () => {
    // Arrange
    placesRepository.docs = [FAIR_COPY, { ...FAIR, isDeleted: true }];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?date=2026-12-01");

    // Assert
    expect(res.body.data.buildings.map(({ items }: { items: Array<{ notice: Stored }> }) => items.map((item) => item.notice))).toEqual([
      [{ sourceId: "skku-main", articleNo: 142201, title: "채용설명회 안내", department: "학부통합(학사)" }],
      [{ sourceId: "skku-main", articleNo: 142201, title: "채용설명회 안내", department: "학부통합(학사)" }],
    ]);
  });

  it.each(["2026-13-01", "2026-02-30", "20261201", "tomorrow"])("answers 400 INVALID_DATE for date=%s, with no cache header", async (date) => {
    // Act
    const res = await request(app.getHttpServer()).get(`/v2/notices/places?date=${date}`);

    // Assert
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_DATE");
    expect(res.body.error.message).toContain("date");
    expect(res.headers["cache-control"]).toBeUndefined();
  });

  it("answers 500 when building cannot be read, never an empty day", async () => {
    // Arrange
    buildingRepository.failWith = new Error("mongo down");
    buildingRepository.buildings = [...buildingRepository.buildings];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?date=2026-12-03");

    // Assert
    expect(res.status).toBe(500);
  });
});
