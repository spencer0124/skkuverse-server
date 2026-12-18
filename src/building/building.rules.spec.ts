/**
 * The building rules every sub-module shares: which buildings are facilities,
 * the building number users see (buildNo without its campus digit), and the
 * one minter of each root building brand: a skkuId is a positive safe integer
 * that every production id passes, and buildNo and spaceCd are any non-empty
 * string. And isCampus, the guard of the root Campus over CAMPUSES. And
 * toFacilityKind: a facility row's SKKU category becomes one of the fixed
 * kinds with its own bilingual label, a category the table does not name
 * falls to `other` with SKKU's label, and the PC room category is left out.
 */
import { FACILITY_KINDS } from "./building.constants";
import type { BuildNo, FacilityKind } from "./building.types";
import { hasBuildNo, isBuildNo, isCampus, isSkkuId, isSpaceCd, toDisplayNo, toFacilityKind } from "./building.rules";

describe("hasBuildNo", () => {
  it.each([
    ["227", true],
    ["", false],
    [null, false],
  ])("buildNo %j → %s", (buildNo, expected) => {
    // Act & Assert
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
    // Act & Assert
    expect(toDisplayNo(buildNo as BuildNo, campus)).toBe(displayNo);
  });

  it("has no display number without a buildNo", () => {
    // Act & Assert
    expect(toDisplayNo(null, "nsc")).toBeNull();
  });
});

describe("building brand minters", () => {
  it.each([1, 88, Number.MAX_SAFE_INTEGER])("isSkkuId accepts %p", (id) => {
    // Act & Assert
    expect(isSkkuId(id)).toBe(true);
  });

  it("isSkkuId accepts every production id, 1 to 88", () => {
    // Arrange
    // A business rule such as "at least 100" in the minter would reject them all and stop the sync (ADR 0010, D4).
    const productionIds = Array.from({ length: 88 }, (_, i) => i + 1);

    // Act
    const rejected = productionIds.filter((id) => !isSkkuId(id));

    // Assert
    expect(rejected).toEqual([]);
  });

  it.each([0, -1, 2.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN])("isSkkuId rejects %p", (id) => {
    // Act & Assert
    expect(isSkkuId(id)).toBe(false);
  });

  it.each([
    ["", false],
    ["1", true],
    ["227", true],
    ["248101", true],
  ])("isBuildNo(%j) → %s", (buildNo, expected) => {
    // Act & Assert
    expect(isBuildNo(buildNo)).toBe(expected);
  });

  it.each([
    ["", false],
    ["1", true],
    ["227", true],
    ["248101", true],
  ])("isSpaceCd(%j) → %s", (spaceCd, expected) => {
    // Act & Assert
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
    // Act & Assert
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
    // Arrange
    const category = { ko, en: "SKKU's own English name" };

    // Act & Assert
    expect(toFacilityKind({ category })).toEqual({ kind, label });
  });

  it("leaves out PC실, which SKKU files libraries, labs and cafes under", () => {
    // Act & Assert
    expect(toFacilityKind({ category: { ko: "PC실", en: "PC room" } })).toBeNull();
  });

  it("files an unnamed category under other with SKKU's own label", () => {
    // Arrange
    const category = { ko: "휴게실", en: "Lounge" };

    // Act & Assert
    expect(toFacilityKind({ category })).toEqual({ kind: "other", label: { ko: "휴게실", en: "Lounge" } });
  });

  it.each(["문구", "프린트", "ATM기", "atm", " 커피", "커피 "])("matches the whole category name, so %j is other", (ko) => {
    // Act & Assert
    expect(toFacilityKind({ category: { ko, en: "x" } })?.kind).toBe("other");
  });

  it("reads the Korean category name only", () => {
    // Act & Assert
    expect(toFacilityKind({ category: { ko: "휴게실", en: "커피" } })?.kind).toBe("other");
  });
});

describe("facility kinds in display order", () => {
  it("lists the named kinds in the order the sheet shows them, and other last", () => {
    // Arrange
    const namedKinds: FacilityKind[] = ["printer", "cafe", "convenienceStore", "store", "atm", "vendingMachine", "aed"];

    // Act & Assert
    expect(FACILITY_KINDS).toEqual([...namedKinds, "other"]);
  });
});
