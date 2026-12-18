/**
 * `GET /v2/notices/places`: a window of up to seven days' notice schedule entries grouped by the campus building their
 * places stand in, for the app's map tab. An entry is any stored item or part with an occurrence in the window, listed
 * with every such occurrence, each whole, once under each building one of its places opens on the campus map, with only
 * its places there, in the notice's order. A place with no stored id, off campus or with an id building names no sheet
 * for is left out, and an entry left with none is too. A notice posted on several boards shows once, as its earliest
 * copy, and entries of different notices that announce one event show once, as the first notice's, which lists the
 * others in `foldedNotices`. Buildings come by item count, then name; items by their first occurrence. The window defaults to today in
 * Asia/Seoul and the six days after it; a bad date is a 400 INVALID_DATE, and one bound alone, `to` before `from` or more
 * than seven days a 400 INVALID_PARAMS. The answer is `private` for five minutes and names the request's language.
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
import { noticePlacesWindow } from "../../../src/notices/v2/places/notices-v2-places.wire";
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

// WHY: one notice per behavior, all in the week from 2026-12-01: a room in each of two buildings, two rooms in one, a deadline,
// a span of days on a facility, a weekly series, places with no sheet, and a copy.
const FAIR = notice(1, [entry("i1", "채용설명회", { status: "rescheduled", start: at("2026-12-01", "14:00"), end: at("2026-12-01", "16:00"), places: [pinned("경영관 33B101호", "space:hssc:33B101"), pinned("자과캠 오디토리움", "space:nsc:48B108")] })], { sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: "경력개발팀" });
const CAMP = notice(2, [entry("i2", "겨울 진로 캠프", { start: at("2026-12-01", "10:00"), end: at("2026-12-01", "17:00"), places: [pinned("경영관 33101호", "space:hssc:33101"), pinned("경영관 33102호", "space:hssc:33102")] })]);
const REPORT = notice(3, [entry("i1", "심사결과 보고서 제출 마감", { end: at("2026-12-01", "17:00"), places: [pinned("법학관 1층 행정실", "building:hssc:102")] })], { department: "" });
const EXHIBITION = notice(4, [entry("i1", "졸업작품전", { start: at("2026-11-28"), end: at("2026-12-04"), places: [pinned("금잔디광장", "facility:hssc:geumjandi-square")] })]);
const LAB = notice(5, [entry("i1", "실습", { start: at("2026-11-03", "09:00"), end: at("2026-11-03", "10:00"), rrule: { freq: "weekly", byDay: ["TU", "TH"], until: "2026-12-15" }, places: [pinned("경영관", "building:hssc:133")] })]);
const LECTURE = notice(6, [entry("i1", "LLM 특강", { status: "tentative", start: at("2026-12-01", "18:30"), end: at("2026-12-01", "20:30"), places: [pinned("삼성학술정보관 세미나실", "building:nsc:248")] })]);
const NOWHERE = notice(7, [
  entry("i1", "국회 견학", { start: at("2026-12-01", "13:00"), places: [{ text: "국회도서관", reason: "offcampus" }, pinned("없는 건물", "building:hssc:999")] }),
  entry("i2", "외부 설명회", { start: at("2026-12-01", "15:00"), places: [{ text: "롯데인재개발원 오산캠퍼스", reason: "offcampus" }] }),
]);
const FAIR_COPY = notice(8, FAIR.schedule ? (FAIR.schedule as { items: Stored[] }).items : [], { sourceId: "skku-main", articleNo: 142201, title: "채용설명회 안내", department: "학부통합(학사)", dupOf: FAIR._id });

// WHY: two notices of different boards that announce one event, each with its own title for it.
const JOINT_EVENT = { start: at("2026-12-02", "13:00"), end: at("2026-12-02", "18:30"), places: [pinned("경영관 33101호", "space:hssc:33101")] };
const JOINT_FIRST = notice(10, [entry("i1", "공동 학술대회", JOINT_EVENT)]);
const JOINT_SECOND = notice(11, [entry("i1", "2026 공동 학술대회", JOINT_EVENT)]);

const notified = (n: number, department: string | null = "학생지원팀") => ({ sourceId: "skku-notice02", articleNo: 1000 + n, title: `공지 ${n}`, department });
const FAIR_NOTICE = { sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: "경력개발팀" };
const timed = (date: string, start: string, end: string) => ({ start: at(date, start), end: at(date, end) });

const WEEK = {
  from: "2026-12-01",
  to: "2026-12-07",
  buildings: [
    {
      building: BUSINESS,
      items: [
        { notice: notified(5), itemId: "i1", title: "실습", status: "scheduled", places: [place("경영관", "경영관 33", 12, null)], occurrences: [timed("2026-12-01", "09:00", "10:00"), timed("2026-12-03", "09:00", "10:00")], foldedNotices: [] },
        { notice: notified(2), itemId: "i2", title: "겨울 진로 캠프", status: "scheduled", places: [place("경영관 33101호", "경영관 33101", 12, "33101"), place("경영관 33102호", "경영관 33102", 12, "33102")], occurrences: [timed("2026-12-01", "10:00", "17:00")], foldedNotices: [] },
        { notice: FAIR_NOTICE, itemId: "i1", title: "채용설명회", status: "rescheduled", places: [place("경영관 33B101호", "경영관 33B101", 12, "33B101")], occurrences: [timed("2026-12-01", "14:00", "16:00")], foldedNotices: [] },
      ],
    },
    {
      building: LIBRARY,
      items: [
        { notice: FAIR_NOTICE, itemId: "i1", title: "채용설명회", status: "rescheduled", places: [place("자과캠 오디토리움", "삼성학술정보관 48B108", 27, "48B108")], occurrences: [timed("2026-12-01", "14:00", "16:00")], foldedNotices: [] },
        { notice: notified(6), itemId: "i1", title: "LLM 특강", status: "tentative", places: [place("삼성학술정보관 세미나실", "삼성학술정보관 48", 27, null)], occurrences: [timed("2026-12-01", "18:30", "20:30")], foldedNotices: [] },
      ],
    },
    {
      building: SQUARE,
      items: [{ notice: notified(4), itemId: "i1", title: "졸업작품전", status: "scheduled", places: [{ text: "금잔디광장", name: "금잔디광장", mapTarget: { skkuId: 64, spaceCd: null } }], occurrences: [{ start: at("2026-11-28"), end: at("2026-12-04") }], foldedNotices: [] }],
    },
    {
      building: LAW,
      items: [{ notice: notified(3, null), itemId: "i1", title: "심사결과 보고서 제출 마감", status: "scheduled", places: [place("법학관 1층 행정실", "법학관 2", 3, null)], occurrences: [{ end: at("2026-12-01", "17:00") }], foldedNotices: [] }],
    },
  ],
};

const summary = (body: { data: { buildings: Array<{ building: Stored; items: Array<Stored & { occurrences: Stored[] }> }> } }) =>
  body.data.buildings.map(({ building, items }) => [building.name, items.map((item) => [item.title, item.occurrences])]);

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
  it("groups the week's entries by building, an entry in two buildings under both, by item count then name, items by their first occurrence", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-01&to=2026-12-07");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticePlacesWindow, res.body.data);
    expect(res.body.data).toEqual(WEEK);
  });

  it("is private for five minutes and names the request's language", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-01&to=2026-12-07").set("Accept-Language", "en");

    // Assert
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
    expect(res.body.meta).toEqual({ lang: "en" });
  });

  it("answers today in Asia/Seoul and the six days after it when no window is given, not from the UTC date", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places");

    // Assert
    expect(res.status).toBe(200);
    expect([res.body.data.from, res.body.data.to]).toEqual(["2026-12-01", "2026-12-07"]);
    expect(res.body.data.from).not.toBe("2026-11-30");
    expect(res.body.data).toEqual(WEEK);
  });

  it("lists each session of a series inside the window, and a span of days once, whole, on any of its days", async () => {
    // Act
    const nextWeek = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-08&to=2026-12-14");
    const oneDay = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-02&to=2026-12-02");

    // Assert
    expect(summary(nextWeek.body)).toEqual([["경영관", [["실습", [timed("2026-12-08", "09:00", "10:00"), timed("2026-12-10", "09:00", "10:00")]]]]]);
    expect(summary(oneDay.body)).toEqual([["금잔디광장", [["졸업작품전", [{ start: at("2026-11-28"), end: at("2026-12-04") }]]]]]);
  });

  it("answers no building for a window with no entry", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?from=2027-06-01&to=2027-06-07");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticePlacesWindow, res.body.data);
    expect(res.body.data).toEqual({ from: "2027-06-01", to: "2027-06-07", buildings: [] });
  });

  it("shows a notice posted on several boards once, as its earliest copy, and its later copy when that one is gone", async () => {
    // Arrange
    placesRepository.docs = [FAIR_COPY, { ...FAIR, isDeleted: true }];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-01&to=2026-12-07");

    // Assert
    expect(res.body.data.buildings.map(({ items }: { items: Array<{ notice: Stored }> }) => items.map((item) => item.notice))).toEqual([
      [{ sourceId: "skku-main", articleNo: 142201, title: "채용설명회 안내", department: "학부통합(학사)" }],
      [{ sourceId: "skku-main", articleNo: 142201, title: "채용설명회 안내", department: "학부통합(학사)" }],
    ]);
  });

  it("shows one event announced in several notices once, as the first notice's, with the others in foldedNotices", async () => {
    // Arrange
    placesRepository.docs = [JOINT_SECOND, JOINT_FIRST];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-02&to=2026-12-02");

    // Assert
    expect(res.status).toBe(200);
    expectWire(noticePlacesWindow, res.body.data);
    expect(res.body.data.buildings).toEqual([
      {
        building: BUSINESS,
        items: [
          {
            notice: notified(10),
            itemId: "i1",
            title: "공동 학술대회",
            status: "scheduled",
            places: [place("경영관 33101호", "경영관 33101", 12, "33101")],
            occurrences: [timed("2026-12-02", "13:00", "18:30")],
            foldedNotices: [{ notice: notified(11), itemId: "i1" }],
          },
        ],
      },
    ]);
  });

  it("leaves out a notice whose stored schedule the schema refuses, and serves the rest", async () => {
    // Arrange
    const refused = notice(9, [entry("i1", "설명회", { start: at("2026-12-02", "10:00"), places: [pinned("경영관", "building:hssc:133")] }), null as unknown as Stored]);
    placesRepository.docs = [refused, EXHIBITION];

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-01&to=2026-12-07");

    // Assert
    expect(res.status).toBe(200);
    expect(summary(res.body)).toEqual([["금잔디광장", [["졸업작품전", [{ start: at("2026-11-28"), end: at("2026-12-04") }]]]]]);
  });

  it.each([
    ["from=2026-13-01&to=2026-12-07", "INVALID_DATE"],
    ["from=2026-12-01&to=2026-02-30", "INVALID_DATE"],
    ["from=20261201&to=2026-12-07", "INVALID_DATE"],
    ["from=2026-12-01", "INVALID_PARAMS"],
    ["to=2026-12-07", "INVALID_PARAMS"],
    ["from=2026-12-07&to=2026-12-01", "INVALID_PARAMS"],
    ["from=2026-12-01&to=2026-12-08", "INVALID_PARAMS"],
  ])("answers 400 for %s with %s, and no cache header", async (query, code) => {
    // Act
    const res = await request(app.getHttpServer()).get(`/v2/notices/places?${query}`);

    // Assert
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe(code);
    expect(res.body.error.message).toMatch(/from|to/);
    expect(res.headers["cache-control"]).toBeUndefined();
  });

  it("answers 500 when building cannot be read, never an empty window", async () => {
    // Arrange
    buildingRepository.failWith = new Error("mongo down");

    // Act
    const res = await request(app.getHttpServer()).get("/v2/notices/places?from=2026-12-03&to=2026-12-03");

    // Assert
    expect(res.status).toBe(500);
  });
});
