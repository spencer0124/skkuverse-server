/**
 * BuildingSearchService over in-memory repositories. What it guards: the
 * keyword and campus reach both searches (ranking is the query's job), each
 * room group is joined to its building's skkuId, and the meta carries row
 * counts in the documented key order. A search inside one building
 * (ADR 0025, D3) resolves the building from the cached list, searches only its
 * rooms and reads only its facilities, lists no building, answers null for an
 * id no building has and nothing for a building with no number, and holds the
 * campus as a filter beside the building.
 */
import { storedBuilding } from "../../../__tests__/helpers/building/buildings";
import { FakeBuildingRepository } from "../../../__tests__/helpers/fakes/building/building.repository.fake";
import { FakeBuildingSearchRepository } from "../../../__tests__/helpers/fakes/building/building-search.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { FacilityDoc, SpaceDoc } from "../building.document";
import type { BuildingRepository } from "../building.repository";
import type { BuildNo, SkkuId } from "../building.types";
import type { BuildingSearchRepository } from "./building-search.repository";
import { BuildingSearchService } from "./building-search.service";

let search: FakeBuildingSearchRepository;
let buildings: FakeBuildingRepository;
let service: BuildingSearchService;

beforeEach(() => {
  search = new FakeBuildingSearchRepository();
  buildings = new FakeBuildingRepository();
  service = new BuildingSearchService(asReal<BuildingSearchRepository>(search), asReal<BuildingRepository>(buildings));
});

describe("BuildingSearchService.search", () => {
  it("searches both collections with the keyword and campus", async () => {
    // Act
    await service.search("27", "nsc", "ko");

    // Assert
    expect(search.searches).toEqual([
      { collection: "buildings", keyword: "27", campus: "nsc" },
      { collection: "spaces", keyword: "27", campus: "nsc" },
    ]);
  });

  it("searches every campus when the campus is undefined, the schema's value for none", async () => {
    // Act
    await service.search("law", undefined, "ko");

    // Assert
    expect(search.searches.map((s) => s.campus)).toEqual([undefined, undefined]);
  });

  it("joins each room group to its building's skkuId and reports row counts", async () => {
    // Arrange
    search.spaces = {
      items: [
        { spaceCd: "27101", buildNo: "227", campus: "nsc", name: { ko: "실", en: "" }, floor: { ko: "1층", en: "" } },
        { spaceCd: "27102", buildNo: "227", campus: "nsc", name: { ko: "실2", en: "" }, floor: { ko: "1층", en: "" } },
      ] as SpaceDoc[],
    };
    buildings.buildings = [
      storedBuilding({ _id: 22, buildNo: "227", campus: "nsc", name: { ko: "제2공학관27동", en: "" } }),
      storedBuilding({ _id: 1, buildNo: null, campus: "nsc", name: { ko: "정문", en: "" } }),
    ];

    // Act
    const { data, meta } = await service.search("27", "nsc", "ko");

    // Assert
    expect(data.spaces).toEqual([
      expect.objectContaining({ skkuId: 22, buildNo: "227", displayNo: "27", items: expect.any(Array) }),
    ]);
    expect(data.spaces[0]!.items.map((item) => item.name.en)).toEqual(["실", "실2"]);
    expect(meta).toMatchObject({ keyword: "27", buildingCount: 0, spaceCount: 2 });
    expect(Object.keys(meta)).toEqual(["keyword", "buildingCount", "spaceCount", "facilityCount", "counts", "limits"]);
  });

  it("lists no facility for a search with no building, whatever the facilities hold", async () => {
    // Arrange
    search.facilities = [printer("P27", "227", "프린터 27")];

    // Act
    const { data, meta } = await service.search("프린터", undefined, "ko");

    // Assert
    expect(data.facilities).toEqual([]);
    expect(meta.facilityCount).toBe(0);
  });
});

function space(spaceCd: string, buildNo: string, campus: "hssc" | "nsc"): SpaceDoc {
  return { spaceCd, buildNo, campus, name: { ko: `강의실 ${spaceCd}`, en: "" }, floor: { ko: "1층", en: "" } } as SpaceDoc;
}

function printer(_id: string, buildNo: string, name: string): FacilityDoc {
  return {
    _id,
    kind: "facility",
    buildNo: buildNo as BuildNo,
    name: { ko: name, en: "" },
    category: { ko: "프린트매니저", en: "Print manager" },
    floor: { ko: "1층", en: "1F" },
    spaceCd: null,
    keywords: [],
  } as FacilityDoc;
}

describe("BuildingSearchService.searchInBuilding", () => {
  beforeEach(() => {
    buildings.buildings = [
      storedBuilding({ _id: 22, buildNo: "227", campus: "nsc", name: { ko: "제2공학관27동", en: "" } }),
      storedBuilding({ _id: 23, buildNo: "228", campus: "nsc", name: { ko: "제2공학관28동", en: "" } }),
      storedBuilding({ _id: 1, buildNo: null, campus: "nsc", name: { ko: "정문", en: "" } }),
    ];
    search.spaces = { items: [space("27101", "227", "nsc"), space("28101", "228", "nsc"), space("27101A", "228", "nsc")] };
    search.facilities = [printer("P27", "227", "프린터 27"), printer("P28", "228", "프린터 28")];
  });

  it("answers null for an id no building has, and searches nothing", async () => {
    // Act
    const found = await service.searchInBuilding({ skkuId: 999 as SkkuId, keyword: "27101", campus: undefined }, "ko");

    // Assert
    expect(found).toBeNull();
    expect(search.searches).toEqual([]);
  });

  it("searches the building's rooms by its buildNo, never the buildings, and lists none of the others' rooms", async () => {
    // Act
    const found = await service.searchInBuilding({ skkuId: 22 as SkkuId, keyword: "27101", campus: undefined }, "ko");

    // Assert
    expect(search.searches).toEqual([{ collection: "spaces", keyword: "27101", campus: undefined, buildNo: "227" }]);
    expect(found?.data.buildings).toEqual([]);
    expect(found?.data.spaces.map((group) => [group.skkuId, group.items.map((item) => item.spaceCd)])).toEqual([[22, ["27101"]]]);
    expect(found?.meta).toMatchObject({ buildingCount: 0, spaceCount: 1 });
  });

  it("lists the facilities of that building only, and counts them in meta", async () => {
    // Act
    const found = await service.searchInBuilding({ skkuId: 22 as SkkuId, keyword: "프린터", campus: undefined }, "ko");

    // Assert
    expect(found?.data.facilities.map((hit) => hit.id)).toEqual(["P27"]);
    expect(found?.meta.facilityCount).toBe(1);
  });

  it("holds the campus as a filter beside the building: a building of another campus lists no room and no facility", async () => {
    // Act
    const sameCampus = await service.searchInBuilding({ skkuId: 22 as SkkuId, keyword: "프린터", campus: "nsc" }, "ko");
    const otherCampus = await service.searchInBuilding({ skkuId: 22 as SkkuId, keyword: "프린터", campus: "hssc" }, "ko");

    // Assert
    expect(sameCampus?.meta).toMatchObject({ spaceCount: 1, facilityCount: 1 });
    expect(otherCampus?.data).toEqual({ buildings: [], spaces: [], facilities: [] });
  });

  it("answers a building with no number with nothing to list, not null", async () => {
    // Act
    const found = await service.searchInBuilding({ skkuId: 1 as SkkuId, keyword: "정문", campus: undefined }, "ko");

    // Assert
    expect(found?.data).toEqual({ buildings: [], spaces: [], facilities: [] });
    expect(search.searches).toEqual([]);
  });
});
