import { FACILITY_KINDS } from "./building.constants";
import type { BuildNo, FacilityKind } from "./building.types";
import { floorSortKey, hasBuildNo, isBuildNo, isCampus, isSkkuId, isSpaceCd, toDisplayNo, toFacilityKind } from "./building.rules";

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

describe("hasBuildNo", () => {
  it.each([
    ["227", true],
    ["", false],
    [null, false],
  ])("buildNo %j → %s", (buildNo, expected) => {
    expect(hasBuildNo({ buildNo: buildNo as BuildNo | null })).toBe(expected);
  });
});

describe("toDisplayNo", () => {
  it.each([
    ["227", "nsc", "27"],
    ["2027", "nsc", "27"],
    ["102", "hssc", "2"],
    ["100", "hssc", "0"],
    ["1", "hssc", "0"],
    ["227", "hssc", "227"],
    ["E01", "nsc", "E01"],
  ] as const)("shows buildNo %s on %s as %s", (buildNo, campus, displayNo) => {
    expect(toDisplayNo(buildNo as BuildNo, campus)).toBe(displayNo);
  });

  it("has no display number without a buildNo", () => {
    expect(toDisplayNo(null, "nsc")).toBeNull();
  });
});

describe("building brand minters", () => {
  it.each([1, 88, Number.MAX_SAFE_INTEGER])("isSkkuId accepts %p", (id) => {
    expect(isSkkuId(id)).toBe(true);
  });

  it("isSkkuId accepts every production id, 1 to 88", () => {
    const productionIds = Array.from({ length: 88 }, (_, i) => i + 1);

    const rejected = productionIds.filter((id) => !isSkkuId(id));

    expect(rejected).toEqual([]);
  });

  it.each([0, -1, 2.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN])("isSkkuId rejects %p", (id) => {
    expect(isSkkuId(id)).toBe(false);
  });

  it.each([
    ["", false],
    ["1", true],
    ["227", true],
    ["248101", true],
  ])("isBuildNo(%j) → %s", (buildNo, expected) => {
    expect(isBuildNo(buildNo)).toBe(expected);
  });

  it.each([
    ["", false],
    ["1", true],
    ["227", true],
    ["248101", true],
  ])("isSpaceCd(%j) → %s", (spaceCd, expected) => {
    expect(isSpaceCd(spaceCd)).toBe(expected);
  });
});

describe("isCampus", () => {
  it.each([
    ["hssc", true],
    ["nsc", true],
    ["HSSC", false],
    ["", false],
    [null, false],
    [undefined, false],
    [1, false],
  ])("%j → %s", (value, expected) => {
    expect(isCampus(value)).toBe(expected);
  });
});

describe("toFacilityKind", () => {
  it.each([
    ["프린트매니저", "printer", { ko: "프린터", en: "Printer" }],
    ["복사실", "printer", { ko: "프린터", en: "Printer" }],
    ["커피", "cafe", { ko: "카페", en: "Cafe" }],
    ["편의점", "convenienceStore", { ko: "편의점", en: "Convenience store" }],
    ["매점/문구", "store", { ko: "매점", en: "Store" }],
    ["ATM", "atm", { ko: "ATM", en: "ATM" }],
    ["금융", "atm", { ko: "ATM", en: "ATM" }],
    ["자판기", "vendingMachine", { ko: "자판기", en: "Vending machine" }],
    ["제세동기(AED)", "aed", { ko: "AED", en: "AED" }],
  ] as const)("files the category %s under %s with the label of the kind, not SKKU's", (ko, kind, label) => {
    const category = { ko, en: "SKKU's own English name" };

    expect(toFacilityKind({ category })).toEqual({ kind, label });
  });

  it("leaves out PC실, which SKKU files libraries, labs and cafes under", () => {
    expect(toFacilityKind({ category: { ko: "PC실", en: "PC room" } })).toBeNull();
  });

  it("files an unnamed category under other with SKKU's own label", () => {
    const category = { ko: "휴게실", en: "Lounge" };

    expect(toFacilityKind({ category })).toEqual({ kind: "other", label: { ko: "휴게실", en: "Lounge" } });
  });

  it.each(["문구", "프린트", "ATM기", "atm", " 커피", "커피 "])("matches the whole category name, so %j is other", (ko) => {
    expect(toFacilityKind({ category: { ko, en: "x" } })?.kind).toBe("other");
  });

  it("reads the Korean category name only", () => {
    expect(toFacilityKind({ category: { ko: "휴게실", en: "커피" } })?.kind).toBe("other");
  });
});

describe("facility kinds in display order", () => {
  it("lists the named kinds in the order the sheet shows them, and other last", () => {
    const namedKinds: FacilityKind[] = ["printer", "cafe", "convenienceStore", "store", "atm", "vendingMachine", "aed"];

    expect(FACILITY_KINDS).toEqual([...namedKinds, "other"]);
  });
});
