/**
 * floorSortKey: SKKU's Korean floor names in building order, basement first and
 * rooftop last, and every name it does not recognize (including "") after all
 * of them.
 *
 * toFloorDepartments (ADR 0025 D1): the department names a floor's room names
 * carry, as `<letters>학과` or `<letters>학부` with one letter enough and the
 * shortest match taken; a room counts a name once; the names rank by room
 * count, a tie by the lowest room code (compared as text, a null code last);
 * at most two are kept.
 */
import type { SpaceCd } from "../building.types";
import { floorSortKey, toFloorDepartments } from "./building-catalog.rules";
import type { FloorSpace } from "./building-catalog.types";

describe("floorSortKey", () => {
  it.each([
    ["지하2층", -2],
    ["지하1층", -1],
    ["1층", 1],
    ["10층", 10],
    ["옥탑1층", 1001],
    ["옥탑2층", 1002],
  ])("ranks %s at %d", (floorKo, key) => {
    // Act & Assert
    expect(floorSortKey(floorKo)).toBe(key);
  });

  it.each(["", "로비", "1 층", "B1", "지하층", "1층 일부"])("sorts the unrecognized %j last", (floorKo) => {
    // Act & Assert
    expect(floorSortKey(floorKo)).toBe(Infinity);
  });
});

function space(spaceCd: string | null, nameKo: string): FloorSpace {
  return { spaceCd: spaceCd as SpaceCd | null, name: { ko: nameKo, en: "" } };
}

describe("toFloorDepartments", () => {
  it.each([
    ["수학과 사무실", ["수학과"]],
    ["화학과 학생회실", ["화학과"]],
    ["신소재공학부 행정실", ["신소재공학부"]],
    ["Physics학과 연구실", ["Physics학과"]],
    ["열린학과 공용실", ["열린학과"]],
  ])("reads the department in %j", (nameKo, departments) => {
    // Act & Assert
    expect(toFloorDepartments([space("101", nameKo)])).toEqual(departments);
  });

  it("takes the shortest match, so 통계학과학과 yields 통계학과 once", () => {
    // Act & Assert
    expect(toFloorDepartments([space("101", "통계학과학과 사무실")])).toEqual(["통계학과"]);
  });

  it.each(["안전공학 실험실", "전공 강의실", "학과사무실", "강의실 101", ""])("reads no department in %j", (nameKo) => {
    // Act & Assert
    expect(toFloorDepartments([space("101", nameKo)])).toEqual([]);
  });

  it("is empty for a floor with no rooms", () => {
    // Act & Assert
    expect(toFloorDepartments([])).toEqual([]);
  });

  it("counts a room that names two departments for both", () => {
    // Arrange
    const spaces = [space("101", "수학과 통계학과 공동연구실"), space("102", "통계학과 사무실")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["통계학과", "수학과"]);
  });

  it("counts a name once for a room that repeats it", () => {
    // Arrange
    const spaces = [space("101", "수학과 수학과 사무실"), space("102", "통계학과 사무실"), space("103", "통계학과 세미나실")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["통계학과", "수학과"]);
  });

  it("ranks the name that more rooms carry first", () => {
    // Arrange
    const spaces = [space("101", "물리학과 실"), space("102", "수학과 실"), space("103", "수학과 실2")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("breaks a tie by the lowest room code of each name's rooms", () => {
    // Arrange
    const spaces = [space("202", "물리학과 실"), space("301", "수학과 실2"), space("201", "수학과 실")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("compares room codes as text, not as numbers", () => {
    // Arrange
    const spaces = [space("9101", "수학과 실"), space("10201", "물리학과 실")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["물리학과", "수학과"]);
  });

  it("sorts a name whose rooms have no code after a name that has one", () => {
    // Arrange
    const spaces = [space(null, "수학과 실"), space("201", "물리학과 실")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["물리학과", "수학과"]);
  });

  it("takes a name's lowest code from the rooms that have one", () => {
    // Arrange
    const spaces = [space("301", "물리학과 실"), space("302", "물리학과 실2"), space(null, "수학과 실"), space("300", "수학과 실2")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("keeps two names and cuts the third", () => {
    // Arrange
    const spaces = [
      space("101", "화학과 실"),
      space("102", "물리학과 실"),
      space("103", "물리학과 실2"),
      space("104", "수학과 실"),
      space("105", "수학과 실2"),
      space("106", "수학과 실3"),
    ];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("keeps the lower code of two names tied for the last place, and cuts the other", () => {
    // Arrange
    const spaces = [space("103", "화학과 실"), space("102", "물리학과 실"), space("101", "수학과 실"), space("104", "수학과 실2")];

    // Act & Assert
    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });
});
