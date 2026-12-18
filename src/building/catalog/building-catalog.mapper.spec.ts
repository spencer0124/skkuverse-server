/**
 * The building detail's floor list and connections. What it guards:
 *  - floors sort basement → ground → rooftop numerically, and floors with no
 *    number (an empty name, a lobby) follow in the order they first appear;
 *  - spaces keep their input order within a floor and carry only the fields
 *    the floor list shows;
 *  - a connection is read from whichever end is this building, so `fromFloor`
 *    is always this building's floor, and a target missing from the read
 *    leaves the target's number and name empty;
 *  - the English fallback fills empty English names without touching the
 *    repository's objects;
 *  - a cafeteria is served by its conspaceCd with its Korean floor name, and a
 *    missing floor or spaceCd stays null;
 *  - each floor carries the departments of its own rooms;
 *  - a facility is served by its conspaceCd with its kind, label and Korean
 *    floor name; a PC room is left out, an unnamed category is kept as "other"
 *    under SKKU's name, a missing floor stays null; the facilities come in the
 *    order of the kinds, then of the floor's place in the floor list (a floor
 *    that is not listed, or none, last), then by name.
 */
import type { SpaceCd, SkkuId } from "../building.types";
import type { FloorGroup } from "./building-catalog.types";
import type { BuildingLabel, CafeteriaSummary, ConnectionEnds, FacilitySummary, FloorSpaceDoc } from "./building-catalog.document";
import {
  groupByFloor,
  toBuildingCafeterias,
  toBuildingConnections,
  toBuildingFacilities,
  toConnectedSkkuIds,
  withFloorEnFallback,
} from "./building-catalog.mapper";

function space(spaceCd: string, floorKo: string): FloorSpaceDoc {
  return {
    spaceCd: spaceCd as SpaceCd,
    name: { ko: `공간 ${spaceCd}`, en: `Space ${spaceCd}` },
    floor: { ko: floorKo, en: floorKo ? `${floorKo} (en)` : "" },
    conspaceCd: null,
  };
}

const id = (n: number): SkkuId => n as SkkuId;

describe("groupByFloor", () => {
  it("sorts floors numerically from basement to rooftop, unnumbered floors last in first-seen order", () => {
    // Arrange
    const spaces = ["로비", "2층", "옥탑1층", "10층", "", "지하1층", "1층", "지하2층"].map((floor, i) =>
      space(`S${i}`, floor),
    );

    // Act & Assert
    expect(groupByFloor(spaces).map((group) => group.floor.ko)).toEqual([
      "지하2층",
      "지하1층",
      "1층",
      "2층",
      "10층",
      "옥탑1층",
      "로비",
      "",
    ]);
  });

  it("keeps each floor's spaces in input order, with only the fields the floor list shows", () => {
    // Act
    const groups = groupByFloor([space("101", "1층"), space("201", "2층"), space("102", "1층")]);

    // Assert
    expect(groups[0]).toEqual({
      floor: { ko: "1층", en: "1층 (en)" },
      departments: [],
      spaces: [
        { spaceCd: "101", name: { ko: "공간 101", en: "Space 101" }, conspaceCd: null },
        { spaceCd: "102", name: { ko: "공간 102", en: "Space 102" }, conspaceCd: null },
      ],
    });
  });
  it("gives each floor the departments of its own rooms only", () => {
    // Arrange
    const named = (spaceCd: string, floorKo: string, nameKo: string): FloorSpaceDoc => ({ ...space(spaceCd, floorKo), name: { ko: nameKo, en: "" } });
    const spaces = [named("101", "1층", "수학과 사무실"), named("201", "2층", "물리학과 사무실"), named("102", "1층", "강의실")];

    // Act
    const groups = groupByFloor(spaces);

    // Assert
    expect(groups.map((group) => [group.floor.ko, group.departments])).toEqual([
      ["1층", ["수학과"]],
      ["2층", ["물리학과"]],
    ]);
  });

  it("throws on a space without a floor rather than filing it under a made-up one", () => {
    // Arrange
    const floorless = { ...space("102", "1층"), floor: undefined } as unknown as FloorSpaceDoc;

    // Act & Assert
    expect(() => groupByFloor([space("101", "1층"), floorless])).toThrow(TypeError);
  });
});

describe("toBuildingConnections", () => {
  const connections: ConnectionEnds[] = [
    { a: { skkuId: id(1), floor: { ko: "2층", en: "2F" } }, b: { skkuId: id(2), floor: { ko: "3층", en: "3F" } } },
    { a: { skkuId: id(3), floor: { ko: "1층", en: "1F" } }, b: { skkuId: id(1), floor: { ko: "지하1층", en: "B1" } } },
  ];
  const targets: BuildingLabel[] = [
    { _id: id(2), buildNo: "102", displayNo: "2", name: { ko: "수선관", en: "Suseon Hall" } } as BuildingLabel,
  ];

  it("reads each connection from this building's end, whichever side it is on", () => {
    // Act
    const [toTwo, toThree] = toBuildingConnections(id(1), connections, targets);

    // Assert
    expect(toTwo).toEqual({
      targetSkkuId: 2,
      targetBuildNo: "102",
      targetDisplayNo: "2",
      targetName: { ko: "수선관", en: "Suseon Hall" },
      fromFloor: { ko: "2층", en: "2F" },
      toFloor: { ko: "3층", en: "3F" },
    });
    expect(toThree).toMatchObject({
      targetSkkuId: 3,
      fromFloor: { ko: "지하1층", en: "B1" },
      toFloor: { ko: "1층", en: "1F" },
    });
  });

  it("leaves the target's number and name empty when the target was not read", () => {
    // Act
    const [, toThree] = toBuildingConnections(id(1), connections, targets);

    // Assert
    expect(toThree).toMatchObject({
      targetBuildNo: null,
      targetDisplayNo: null,
      targetName: { ko: "", en: "" },
    });
  });
});

describe("toConnectedSkkuIds", () => {
  it("lists each building at the far end once, never this building", () => {
    // Arrange
    const connections: ConnectionEnds[] = [
      { a: { skkuId: id(1), floor: { ko: "1층", en: "1F" } }, b: { skkuId: id(2), floor: { ko: "1층", en: "1F" } } },
      { a: { skkuId: id(2), floor: { ko: "2층", en: "2F" } }, b: { skkuId: id(1), floor: { ko: "2층", en: "2F" } } },
      { a: { skkuId: id(3), floor: { ko: "1층", en: "1F" } }, b: { skkuId: id(1), floor: { ko: "1층", en: "1F" } } },
    ];

    // Act & Assert
    expect(toConnectedSkkuIds(id(1), connections)).toEqual([2, 3]);
  });
});

describe("withFloorEnFallback", () => {
  it("fills empty English floor and space names from Korean, leaving the input as it was", () => {
    // Arrange
    const floors = Object.freeze([
      Object.freeze({
        floor: Object.freeze({ ko: "1층", en: "" }),
        spaces: Object.freeze([
          Object.freeze({ spaceCd: "101" as SpaceCd, name: Object.freeze({ ko: "강의실", en: "" }), conspaceCd: null }),
          Object.freeze({ spaceCd: "102" as SpaceCd, name: Object.freeze({ ko: "실험실", en: "Lab" }), conspaceCd: null }),
        ]),
      }),
    ]);

    // Act
    const [floor] = withFloorEnFallback(floors as never);

    // Assert
    expect(floor).toEqual({
      floor: { ko: "1층", en: "1층" },
      spaces: [
        { spaceCd: "101", name: { ko: "강의실", en: "강의실" }, conspaceCd: null },
        { spaceCd: "102", name: { ko: "실험실", en: "Lab" }, conspaceCd: null },
      ],
    });
    expect(floors[0]!.floor).toEqual({ ko: "1층", en: "" });
  });
});

describe("toBuildingCafeterias", () => {
  it("serves each cafeteria by its conspaceCd, with its Korean floor name and its room", () => {
    // Arrange
    const faculty: CafeteriaSummary = {
      _id: "10201030",
      name: { ko: "패컬티식당", en: "Faculty Dining Hall" },
      floor: { ko: "6층", en: "6F" },
      spaceCd: "10607A" as SpaceCd,
    };

    // Act
    const cafeterias = toBuildingCafeterias([faculty]);

    // Assert
    expect(cafeterias).toEqual([
      { id: "10201030", name: { ko: "패컬티식당", en: "Faculty Dining Hall" }, floor: "6층", spaceCd: "10607A" },
    ]);
  });

  it("keeps a missing floor and spaceCd null and fills an empty English name from Korean", () => {
    // Arrange
    const gusijae: CafeteriaSummary = { _id: "20201040", name: { ko: "구시재식당", en: "" }, floor: null, spaceCd: null };

    // Act
    const cafeterias = toBuildingCafeterias([gusijae]);

    // Assert
    expect(cafeterias).toEqual([{ id: "20201040", name: { ko: "구시재식당", en: "구시재식당" }, floor: null, spaceCd: null }]);
    expect(gusijae.name).toEqual({ ko: "구시재식당", en: "" });
  });
});

describe("toBuildingFacilities", () => {
  function facility(_id: string, categoryKo: string, floorKo: string | null, nameKo: string): FacilitySummary {
    return {
      _id,
      name: { ko: nameKo, en: `${nameKo} (en)` },
      category: { ko: categoryKo, en: `${categoryKo} (en)` },
      floor: floorKo === null ? null : { ko: floorKo, en: `${floorKo} (en)` },
      spaceCd: null,
    };
  }
  const floors = (...floorKos: string[]): FloorGroup[] => floorKos.map((ko) => ({ floor: { ko, en: ko }, departments: [], spaces: [] }));
  const ids = (facilities: ReturnType<typeof toBuildingFacilities>) => facilities.map((served) => served.id);

  it("serves a printer by its conspaceCd with its kind, label, name, Korean floor name and spaceCd", () => {
    // Arrange
    const printer = { ...facility("10501001", "프린트매니저", "1층", "법학관 1층 프린터"), spaceCd: "100A101" as SpaceCd };

    // Act
    const served = toBuildingFacilities([printer], floors("1층"));

    // Assert
    expect(served).toEqual([
      {
        id: "10501001",
        kind: "printer",
        label: { ko: "프린터", en: "Printer" },
        name: { ko: "법학관 1층 프린터", en: "법학관 1층 프린터 (en)" },
        floor: "1층",
        spaceCd: "100A101",
      },
    ]);
  });

  it("leaves out a PC room", () => {
    // Arrange
    const facilities = [facility("1", "PC실", "1층", "법학관 PC실"), facility("2", "복사실", "1층", "복사실")];

    // Act & Assert
    expect(ids(toBuildingFacilities(facilities, floors("1층")))).toEqual(["2"]);
  });

  it("keeps a category it does not name as other, labelled with SKKU's category, and fills an empty English name from Korean", () => {
    // Arrange
    const lounge = { ...facility("1", "휴게실", "2층", "휴게실 A"), category: { ko: "휴게실", en: "" }, name: { ko: "휴게실 A", en: "" } };

    // Act
    const served = toBuildingFacilities([lounge], floors("2층"));

    // Assert
    expect(served).toEqual([
      { id: "1", kind: "other", label: { ko: "휴게실", en: "휴게실" }, name: { ko: "휴게실 A", en: "휴게실 A" }, floor: "2층", spaceCd: null },
    ]);
  });

  it("keeps a facility with no floor, with floor null", () => {
    // Act
    const served = toBuildingFacilities([facility("1", "ATM", null, "ATM")], floors("1층"));

    // Assert
    expect(served).toMatchObject([{ id: "1", kind: "atm", floor: null }]);
  });

  it("orders the kinds as FACILITY_KINDS does, not as the facilities come", () => {
    // Arrange
    const facilities = [
      facility("1", "제세동기(AED)", "1층", "a"),
      facility("2", "휴게실", "1층", "a"),
      facility("3", "ATM", "1층", "a"),
      facility("4", "커피", "1층", "a"),
      facility("5", "자판기", "1층", "a"),
      facility("6", "매점/문구", "1층", "a"),
      facility("7", "프린트매니저", "1층", "a"),
      facility("8", "편의점", "1층", "a"),
    ];

    // Act
    const served = toBuildingFacilities(facilities, floors("1층"));

    // Assert
    expect(served.map((item) => item.kind)).toEqual(["printer", "cafe", "convenienceStore", "store", "atm", "vendingMachine", "aed", "other"]);
  });

  it("orders a kind by the floor's place in the floor list, then by name, with an unlisted or missing floor last", () => {
    // Arrange
    const printer = (facilityId: string, floorKo: string | null, nameKo: string) => facility(facilityId, "프린트매니저", floorKo, nameKo);
    const facilities = [
      printer("x", null, "가"),
      printer("b", "3층", "나"),
      printer("y", "9층", "나"),
      printer("c", "10층", "가"),
      printer("a", "3층", "가"),
      printer("z", "지하1층", "다"),
    ];

    // Act
    const served = toBuildingFacilities(facilities, floors("지하1층", "3층", "10층"));

    // Assert
    expect(ids(served)).toEqual(["z", "a", "b", "c", "x", "y"]);
  });

  it("places a floor by its position in the list, not by its name", () => {
    // Arrange
    const facilities = [facility("ten", "커피", "10층", "가"), facility("two", "커피", "2층", "나")];

    // Act
    const served = toBuildingFacilities(facilities, floors("2층", "10층"));

    // Assert
    expect(ids(served)).toEqual(["two", "ten"]);
  });

  it("serves nothing for no facilities", () => {
    // Act & Assert
    expect(toBuildingFacilities([], floors("1층"))).toEqual([]);
  });

  it("leaves the facilities it was given as they were", () => {
    // Arrange
    const facilities = Object.freeze([
      Object.freeze({ ...facility("2", "커피", "1층", "나"), name: Object.freeze({ ko: "나", en: "" }) }),
      Object.freeze(facility("1", "커피", "1층", "가")),
    ]);

    // Act
    const served = toBuildingFacilities(facilities, floors("1층"));

    // Assert
    expect(ids(served)).toEqual(["1", "2"]);
    expect(facilities[0]!.name).toEqual({ ko: "나", en: "" });
  });
});
