import type { SpaceCd } from "../building.types";
import { floorSortKey, hasDistinctFacilityName, toFloorDepartments } from "./building-catalog.rules";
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
    expect(floorSortKey(floorKo)).toBe(key);
  });

  it.each(["", "로비", "1 층", "B1", "지하층", "1층 일부"])("sorts the unrecognized %j last", (floorKo) => {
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
    expect(toFloorDepartments([space("101", nameKo)])).toEqual(departments);
  });

  it("takes the shortest match, so 통계학과학과 yields 통계학과 once", () => {
    expect(toFloorDepartments([space("101", "통계학과학과 사무실")])).toEqual(["통계학과"]);
  });

  it.each(["안전공학 실험실", "전공 강의실", "학과사무실", "강의실 101", ""])("reads no department in %j", (nameKo) => {
    expect(toFloorDepartments([space("101", nameKo)])).toEqual([]);
  });

  it("is empty for a floor with no rooms", () => {
    expect(toFloorDepartments([])).toEqual([]);
  });

  it("counts a room that names two departments for both", () => {
    const spaces = [space("101", "수학과 통계학과 공동연구실"), space("102", "통계학과 사무실")];

    expect(toFloorDepartments(spaces)).toEqual(["통계학과", "수학과"]);
  });

  it("counts a name once for a room that repeats it", () => {
    const spaces = [space("101", "수학과 수학과 사무실"), space("102", "통계학과 사무실"), space("103", "통계학과 세미나실")];

    expect(toFloorDepartments(spaces)).toEqual(["통계학과", "수학과"]);
  });

  it("ranks the name that more rooms carry first", () => {
    const spaces = [space("101", "물리학과 실"), space("102", "수학과 실"), space("103", "수학과 실2")];

    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("breaks a tie by the lowest room code of each name's rooms", () => {
    const spaces = [space("202", "물리학과 실"), space("301", "수학과 실2"), space("201", "수학과 실")];

    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("compares room codes as text, not as numbers", () => {
    const spaces = [space("9101", "수학과 실"), space("10201", "물리학과 실")];

    expect(toFloorDepartments(spaces)).toEqual(["물리학과", "수학과"]);
  });

  it("sorts a name whose rooms have no code after a name that has one", () => {
    const spaces = [space(null, "수학과 실"), space("201", "물리학과 실")];

    expect(toFloorDepartments(spaces)).toEqual(["물리학과", "수학과"]);
  });

  it("takes a name's lowest code from the rooms that have one", () => {
    const spaces = [space("301", "물리학과 실"), space("302", "물리학과 실2"), space(null, "수학과 실"), space("300", "수학과 실2")];

    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("keeps two names and cuts the third", () => {
    const spaces = [
      space("101", "화학과 실"),
      space("102", "물리학과 실"),
      space("103", "물리학과 실2"),
      space("104", "수학과 실"),
      space("105", "수학과 실2"),
      space("106", "수학과 실3"),
    ];

    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });

  it("keeps the lower code of two names tied for the last place, and cuts the other", () => {
    const spaces = [space("103", "화학과 실"), space("102", "물리학과 실"), space("101", "수학과 실"), space("104", "수학과 실2")];

    expect(toFloorDepartments(spaces)).toEqual(["수학과", "물리학과"]);
  });
});

describe("hasDistinctFacilityName", () => {
  const printer = { ko: "프린터", en: "Printer" };

  it.each([
    ["법학관 1층 프린터", false],
    ["프린터", false],
    ["복사실", true],
    ["1층 복사실 (프린트 가능)", true],
    ["", false],
    ["  ", false],
  ])("name %j beside the label 프린터 → %s", (ko, expected) => {
    expect(hasDistinctFacilityName({ ko, en: "Law Library printer" }, printer)).toBe(expected);
  });

  it("compares the Korean names only, and ignores case", () => {
    expect(hasDistinctFacilityName({ ko: "복사실", en: "Printer" }, printer)).toBe(true);
    expect(hasDistinctFacilityName({ ko: "법학관 ATM 코너", en: "x" }, { ko: "atm", en: "ATM" })).toBe(false);
  });
});
