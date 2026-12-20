// docs/decisions/0025-building-detail-floor-labels-and-facilities.md (D1, D2)

import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import type { BuildingDoc, FacilityDoc, SpaceDoc } from "../../../src/building/building.document";
import { BuildingRepository } from "../../../src/building/building.repository";
import { BuildingCatalogModule } from "../../../src/building/catalog/building-catalog.module";
import { BuildingCatalogRepository } from "../../../src/building/catalog/building-catalog.repository";
import { buildingDetail } from "../../../src/building/catalog/building-catalog.wire";
import { storedBuilding } from "../../helpers/building/buildings";
import { facilityRows } from "../../helpers/building/facility-rows";
import { FakeBuildingCatalogRepository } from "../../helpers/fakes/building/building-catalog.repository.fake";
import { FakeBuildingRepository } from "../../helpers/fakes/building/building.repository.fake";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { buildTestApp } from "../../helpers/nest/build-test-app";

let app: NestExpressApplication;
let httpServer: import("http").Server;
let buildings: FakeBuildingRepository;
let catalog: FakeBuildingCatalogRepository;

const LAW: BuildingDoc = storedBuilding({ _id: 1, buildNo: "100", campus: "hssc", name: { ko: "법학관", en: "Law" } });

function room(spaceCd: string, floorKo: string, nameKo: string): SpaceDoc {
  return {
    spaceCd,
    buildNo: "100",
    campus: "hssc",
    name: { ko: nameKo, en: "" },
    buildingName: { ko: "법학관", en: "Law" },
    floor: { ko: floorKo, en: "" },
    conspaceCd: null,
  } as SpaceDoc;
}

const ROOMS: SpaceDoc[] = [
  room("100A101", "1층", "강의실 101"),
  room("100B201", "2층", "수학과 사무실"),
  room("100B202", "2층", "수학과 세미나실"),
  room("100B203", "2층", "통계학과 연구실"),
  room("100B204", "2층", "물리학과 실험실"),
];

function facilitiesOf(...rows: Array<Record<string, unknown>>): FacilityDoc[] {
  return rows as unknown as FacilityDoc[];
}

beforeAll(async () => {
  buildings = new FakeBuildingRepository();
  catalog = new FakeBuildingCatalogRepository();
  app = await buildTestApp({
    imports: [BuildingCatalogModule],
    overrides: [
      { provide: BuildingRepository, useValue: buildings },
      { provide: BuildingCatalogRepository, useValue: catalog },
    ],
  });
  httpServer = app.getHttpServer();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  Object.assign(buildings, new FakeBuildingRepository());
  Object.assign(catalog, new FakeBuildingCatalogRepository());
  catalog.buildings = [LAW];
  catalog.spaces = ROOMS;
});

describe("GET /building/:skkuId floors[].departments", () => {
  it("lists the departments a floor's room names carry, the most common first and at most two", async () => {
    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.floors.map((floor: { floor: { ko: string }; departments: string[] }) => [floor.floor.ko, floor.departments])).toEqual([
      ["1층", []],
      ["2층", ["수학과", "통계학과"]],
    ]);
  });
});

describe("GET /building/:skkuId facilities", () => {
  it("places a printer on 1층 on the floor of that name", async () => {
    // Arrange
    catalog.facilities = facilitiesOf(facilityRows().printer);

    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.facilities).toEqual([
      {
        id: "10501001",
        kind: "printer",
        label: { ko: "프린터", en: "Printer" },
        name: { ko: "프린트매니저 법학관 1층", en: "Print Manager Law School 1F" },
        floor: "1층",
        spaceCd: null,
      },
    ]);
    expect(res.body.data.floors.map((floor: { floor: { ko: string } }) => floor.floor.ko)).toContain(res.body.data.facilities[0].floor);
  });

  it("leaves out a PC room, which SKKU files rooms of other kinds under", async () => {
    // Arrange
    const rows = facilityRows();
    catalog.facilities = facilitiesOf(rows.pcRoom, rows.printer);

    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.body.data.facilities).toMatchObject([{ id: "10501001" }]);
  });

  it("keeps a category it does not name as other, labelled with SKKU's own, and fills an empty English name from Korean", async () => {
    // Arrange
    catalog.facilities = facilitiesOf(facilityRows().lounge);

    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.body.data.facilities).toEqual([
      {
        id: "10599003",
        kind: "other",
        label: { ko: "휴게실", en: "Lounge" },
        name: { ko: "법학관 휴게실", en: "법학관 휴게실" },
        floor: "2층",
        spaceCd: null,
      },
    ]);
  });

  it("serves a facility with no floor, with floor null", async () => {
    // Arrange
    catalog.facilities = facilitiesOf(facilityRows().atmWithoutFloor);

    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.body.data.facilities).toMatchObject([{ id: "10504004", kind: "atm", floor: null }]);
  });

  it("leaves out a row that does not parse and a row of another building, and serves the rest", async () => {
    // Arrange
    const rows = facilityRows();
    catalog.facilities = facilitiesOf(rows.withoutName, rows.otherBuilding, rows.printer);

    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.facilities).toMatchObject([{ id: "10501001" }]);
  });

  it("orders the facilities by kind, a printer before an ATM before a kind the server does not name", async () => {
    // Arrange
    const rows = facilityRows();
    catalog.facilities = facilitiesOf(rows.lounge, rows.atmWithoutFloor, rows.printer);

    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.body.data.facilities).toMatchObject([{ kind: "printer" }, { kind: "atm" }, { kind: "other" }]);
  });

  it("serves an empty list for a building with no facility rows", async () => {
    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.body.data.facilities).toEqual([]);
  });
});

describe("GET /building/:skkuId departments and facilities against the wire schema", () => {
  it("serves /building/:skkuId as buildingDetail declares, with a department and facilities", async () => {
    // Arrange
    const rows = facilityRows();
    catalog.facilities = facilitiesOf(rows.printer, rows.lounge, rows.atmWithoutFloor);

    // Act
    const res = await request(httpServer).get("/building/1");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data.facilities).toMatchObject([{ kind: "printer" }, { kind: "atm" }, { kind: "other" }]);
    expect(res.body.data.floors[1].departments).toEqual(["수학과", "통계학과"]);
    expectWire(buildingDetail, res.body.data);
  });
});
