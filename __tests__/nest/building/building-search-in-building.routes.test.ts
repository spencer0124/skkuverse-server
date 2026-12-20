// docs/decisions/0025-building-detail-floor-labels-and-facilities.md (D3)
// docs/decisions/0011-test-strategy.md (D6)
// docs/decisions/0006-building-search-relevance-ranking.md

import fs from "fs";
import path from "path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { APP_BOOT_TIMEOUT_MS, MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, assertConfigReaches, startMongod, type TestMongod } from "../../helpers/mongod";
import { appModulesUnder } from "../../helpers/nest/app-modules";
import { buildingSearchData, buildingSearchMeta } from "../../../src/building/search/building-search.wire";

type BuildTestApp = typeof import("../../helpers/nest/build-test-app")["buildTestApp"];
type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");

interface Fixture {
  buildings: Array<Record<string, unknown>>;
  spaces: Array<Record<string, unknown>>;
  facilities: Array<Record<string, unknown>>;
}

interface SpaceGroupBody {
  skkuId: number | null;
  items: Array<{ spaceCd: string | null }>;
}

const SUSEON = 61;
const HOAM = 62;
const ENGINEERING = 63;
const MAIN_GATE = 90;

function storedBuildingDoc(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    type: "building",
    description: { ko: "", en: "" },
    location: { type: "Point", coordinates: [126.99, 37.58] },
    image: { url: null, filename: null },
    accessibility: { elevator: false, toilet: false, detail: null },
    skkuCreatedAt: null,
    skkuUpdatedAt: null,
    ...fields,
  };
}

let mongod: TestMongod;
let db: Db;
let app: NestExpressApplication;

function searchFor(keyword: string, query = "") {
  return request(app.getHttpServer()).get(`/building/search?q=${encodeURIComponent(keyword)}${query}`);
}

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/building-search-in-building.fixture.json"), "utf8")) as Fixture;
  const skkumap = db.getClient().db(config.building.dbName);
  await skkumap.collection(config.building.collections.buildings).insertMany(fixture.buildings.map(storedBuildingDoc) as never[]);
  await skkumap.collection(config.building.collections.spaces).insertMany(fixture.spaces as never[]);
  await skkumap.collection(config.building.collections.facilities).insertMany(fixture.facilities as never[]);
}, MONGOD_START_TIMEOUT_MS);

beforeAll(async () => {
  const { buildTestApp } = require("../../helpers/nest/build-test-app") as { buildTestApp: BuildTestApp };
  app = await buildTestApp({ imports: appModulesUnder("src/building/search/"), role: "api" });
}, APP_BOOT_TIMEOUT_MS);

afterAll(async () => {
  try {
    await app?.close();
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

describe("GET /building/search without skkuId", () => {
  it("searches every building's rooms, so a code prefix reaches the second building's room too", async () => {
    // Act
    const res = await searchFor("61101");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.spaces.map((group: SpaceGroupBody) => [group.skkuId, group.items.map((item) => item.spaceCd)])).toEqual([
      [SUSEON, ["61101"]],
      [HOAM, ["61101A"]],
    ]);
  });

  it("lists no facility and counts none, though the building has facility rows that match", async () => {
    // Act
    const res = await searchFor("프린터");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.facilities).toEqual([]);
    expect(res.body.meta.facilityCount).toBe(0);
  });

  it("finds a building's rooms by its name, as it did", async () => {
    // Act
    const res = await searchFor("수선관");

    // Assert
    expect(res.body.data.buildings.map((building: { _id: number }) => building._id)).toEqual([SUSEON]);
    expect(res.body.data.spaces[0].items.map((item: { spaceCd: string }) => item.spaceCd).sort()).toEqual(["61101", "61102", "61201", "61301"]);
  });
});

describe("GET /building/search with skkuId", () => {
  it("returns only that building's room for a room code, not the other building's 61101A", async () => {
    // Act
    const res = await searchFor("61101", `&skkuId=${SUSEON}`);

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.buildings).toEqual([]);
    expect(res.body.data.spaces.map((group: SpaceGroupBody) => [group.skkuId, group.items.map((item) => item.spaceCd)])).toEqual([[SUSEON, ["61101"]]]);
    expect(res.body.meta).toMatchObject({ buildingCount: 0, spaceCount: 1, facilityCount: 0 });
  });

  it("ranks the building's rooms by the code tiers: an exact code first, then the prefix matches by code", async () => {
    // Act
    const exact = await searchFor("61102", `&skkuId=${SUSEON}`);
    const prefix = await searchFor("611", `&skkuId=${SUSEON}`);

    // Assert
    expect(exact.body.data.spaces[0].items.map((item: { spaceCd: string }) => item.spaceCd)).toEqual(["61102"]);
    expect(prefix.body.data.spaces[0].items.map((item: { spaceCd: string }) => item.spaceCd)).toEqual(["61101", "61102"]);
  });

  it("returns no room for the building's own name, though every room carries it, and still finds a room named with it", async () => {
    // Act
    const byKoreanName = await searchFor("수선관", `&skkuId=${SUSEON}`);
    const byEnglishName = await searchFor("Suseon Hall", `&skkuId=${SUSEON}`);
    const globalByEnglishName = await searchFor("Suseon Hall");

    // Assert
    expect(byKoreanName.body.data.spaces[0].items.map((item: { spaceCd: string }) => item.spaceCd)).toEqual(["61301"]);
    expect(byEnglishName.body.data.spaces).toEqual([]);
    expect(globalByEnglishName.body.meta.spaceCount).toBe(4);
  });

  it("finds a printer by its label, which neither its name nor its keywords hold", async () => {
    // Act
    const res = await searchFor("프린터", `&skkuId=${SUSEON}`);

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.facilities).toEqual([
      {
        id: "F-PRINTER",
        kind: "printer",
        label: { ko: "프린터", en: "Printer" },
        name: { ko: "프린트매니저 1호기", en: "Print Manager #1" },
        floor: { ko: "1층", en: "1F" },
        spaceCd: "61101",
      },
    ]);
    expect(res.body.meta.facilityCount).toBe(1);
  });

  it("finds a facility by a keyword, and by the Korean or English name", async () => {
    // Act
    const byKeyword = await searchFor("음료", `&skkuId=${SUSEON}`);
    const byEnglishName = await searchFor("suseon coffee", `&skkuId=${SUSEON}`);

    // Assert
    expect(byKeyword.body.data.facilities.map((hit: { id: string }) => hit.id)).toEqual(["F-VENDING"]);
    expect(byEnglishName.body.data.facilities.map((hit: { id: string }) => hit.id)).toEqual(["F-CAFE"]);
  });

  it("never lists a PC room, a row with no floor, another building's row, a cafeteria or a row that fails the schema", async () => {
    // Act
    const res = await searchFor("프린트", `&skkuId=${SUSEON}`);
    const everyRow = await searchFor("all-rows", `&skkuId=${SUSEON}`);

    // Assert
    expect(res.body.data.facilities.map((hit: { id: string }) => hit.id)).toEqual(["F-PRINTER"]);
    expect(everyRow.body.data.facilities.map((hit: { id: string }) => hit.id)).toEqual(["F-PRINTER", "F-CAFE", "F-VENDING"]);
  });

  it("serves the hits as the wire schemas declare, with the English side filled in", async () => {
    // Act
    const res = await request(app.getHttpServer()).get(`/building/search?q=all-rows&skkuId=${SUSEON}`).set("Accept-Language", "en");
    const { lang, ...meta } = res.body.meta;

    // Assert
    expect(lang).toBe("en");
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
    expectWire(buildingSearchData, res.body.data);
    expectWire(buildingSearchMeta, meta);
    expect(res.body.data.facilities[2]).toMatchObject({ name: { ko: "음료 자판기", en: "음료 자판기" }, label: { ko: "자판기", en: "Vending machine" } });
  });

  it("holds the campus as a filter beside the building", async () => {
    // Act
    const sameCampus = await searchFor("61101", `&campus=hssc&skkuId=${SUSEON}`);
    const otherCampus = await searchFor("61101", `&campus=nsc&skkuId=${SUSEON}`);
    const otherCampusFacility = await searchFor("프린터", `&campus=nsc&skkuId=${SUSEON}`);

    // Assert
    expect(sameCampus.body.meta).toMatchObject({ spaceCount: 1 });
    expect(otherCampus.status).toBe(200);
    expect(otherCampus.body.data).toEqual({ buildings: [], spaces: [], facilities: [] });
    expect(otherCampusFacility.body.data).toEqual({ buildings: [], spaces: [], facilities: [] });
  });

  it("searches a second building by its own rooms and facilities", async () => {
    // Act
    const hoam = await searchFor("프린터", `&skkuId=${HOAM}`);
    const engineering = await searchFor("63101", `&skkuId=${ENGINEERING}`);

    // Assert
    expect(hoam.body.data.facilities.map((hit: { id: string }) => hit.id)).toEqual(["F-OTHER-BUILDING"]);
    expect(engineering.body.data.spaces.map((group: SpaceGroupBody) => group.items.map((item) => item.spaceCd))).toEqual([["63101"]]);
  });

  it("answers a building with no number with nothing to list", async () => {
    // Act
    const res = await searchFor("정문", `&skkuId=${MAIN_GATE}`);

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ buildings: [], spaces: [], facilities: [] });
  });

  it("answers 404 NOT_FOUND naming the id when no building has it, as the detail does", async () => {
    // Act
    const res = await searchFor("61101", "&skkuId=999");

    // Assert
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual({ code: "NOT_FOUND", message: "Building 999 not found" });
  });

  it.each(["abc", "0", "-1", ""])("rejects skkuId %j with 400 INVALID_ID", async (skkuId) => {
    // Act
    const res = await searchFor("61101", `&skkuId=${skkuId}`);

    // Assert
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual({ code: "INVALID_ID", message: "skkuId must be a positive integer" });
  });

  it("still answers a missing q with MISSING_QUERY first", async () => {
    // Act
    const res = await request(app.getHttpServer()).get("/building/search?skkuId=abc");

    // Assert
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("MISSING_QUERY");
  });
});
