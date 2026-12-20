import type { Document } from "mongodb";
import type { FacilityDoc } from "../building.document";
import type { BuildNo } from "../building.types";
import { buildingKeywordFilter, inBuildingSpaceSearch, spaceKeywordFilter } from "./building-search.query";
import {
  BUILDING_SEARCH_LIMIT,
  BUILDING_TIERS,
  SPACE_SEARCH_LIMIT,
  SPACE_STRONG_MIN_SCORE,
  SPACE_TIERS,
  SPACE_WEAK_LIMIT,
  isFacilityHit,
  scoreLocally,
} from "./building-search.rules";

function room(
  spaceCd: unknown,
  nameKo: string,
  buildingNameKo: string,
): Record<string, unknown> {
  return {
    spaceCd,
    name: { ko: nameKo, en: "" },
    buildingName: { ko: buildingNameKo, en: "" },
  };
}

describe("room ranking (q=27) — the reported bug", () => {
  const engineering = room("27101", "측량기기성능검사실", "제2공학관27동");
  const dormCode = room("91227", "남자숙실(1227)", "기숙사지관");
  const dormNameOnly = room("29802001", "숙실(271)", "기숙사신관");

  it("ranks a spaceCd prefix hit above a code-substring hit above a name-only hit", () => {
    // Act & Assert
    expect(scoreLocally(SPACE_TIERS, "27", engineering)).toBe(50);
    expect(scoreLocally(SPACE_TIERS, "27", dormCode)).toBe(20);
    expect(scoreLocally(SPACE_TIERS, "27", dormNameOnly)).toBe(5);
  });

  it("scores every room of building 27 into one tier above all dorm noise", () => {
    // Act
    const building27 = [
      room("27101", "측량기기성능검사실", "제2공학관27동"),
      room("27114A", "교육매체지원실", "제2공학관27동"),
      room("27422", "SSIT 강의실", "제2공학관27동"),
    ].map((r) => scoreLocally(SPACE_TIERS, "27", r));
    const noise = [dormCode, dormNameOnly].map((r) => scoreLocally(SPACE_TIERS, "27", r));

    // Assert
    expect(new Set(building27)).toEqual(new Set([50]));
    expect(Math.min(...building27)).toBeGreaterThan(Math.max(...noise));
  });

  it("is not satisfied by the OLD equality predicate (regression guard)", () => {
    // Arrange
    const oldPredicateMatches = (q: string, cd: string): boolean => cd === q;

    // Act
    const or = spaceKeywordFilter("27").$or as Document[];
    const clause = or.find((c) => "spaceCd" in c) as {
      spaceCd: { $regex: string; $options: string };
    };

    // Assert
    expect(oldPredicateMatches("27", "27101")).toBe(false);
    expect(new RegExp(clause.spaceCd.$regex, "i").test("27101")).toBe(true);
  });

  it("ranks an exact code above a prefix match", () => {
    // Act & Assert
    expect(scoreLocally(SPACE_TIERS, "27101", engineering)).toBe(60);
    expect(scoreLocally(SPACE_TIERS, "2710", engineering)).toBe(50);
  });
});

describe("room reachability (q=204) — rooms in a digit-free building", () => {
  const law = room("20401", "법학전문대학원열람실", "법학관");

  it("finds the room by a prefix of its code", () => {
    // Act & Assert
    expect(scoreLocally(SPACE_TIERS, "204", law)).toBe(50);
  });

  it("matches the room through the keyword filter (it did not before)", () => {
    // Act
    const or = spaceKeywordFilter("204").$or as Document[];
    const spaceCdClause = or.find((c) => "spaceCd" in c);

    // Assert
    expect(spaceCdClause).toEqual({
      spaceCd: { $regex: "204", $options: "i" },
    });
  });
});

describe("scoring edge cases from real production rows", () => {
  it("does not throw on spaceCd: null and still scores via name", () => {
    // Arrange
    const orphan = room(null, "숙실(271)", "기숙사신관");

    // Act & Assert
    expect(() => scoreLocally(SPACE_TIERS, "27", orphan)).not.toThrow();
    expect(scoreLocally(SPACE_TIERS, "27", orphan)).toBe(5);
  });

  it("treats a non-string spaceCd as empty rather than matching it", () => {
    // Arrange
    const numeric = room(27101, "측량기기성능검사실", "제2공학관27동");
    const stringy = room("27101", "측량기기성능검사실", "제2공학관27동");

    // Act & Assert
    expect(() => scoreLocally(SPACE_TIERS, "27", numeric)).not.toThrow();
    expect(scoreLocally(SPACE_TIERS, "27", numeric)).toBe(10);
    expect(scoreLocally(SPACE_TIERS, "27", stringy)).toBe(50);
  });

  it("matches the single lowercase spaceCd case-insensitively", () => {
    // Arrange
    const med = room("712115b", "의학교육연구실", "의학관");

    // Act & Assert
    expect(scoreLocally(SPACE_TIERS, "712115b", med)).toBe(60);
    expect(scoreLocally(SPACE_TIERS, "712115B", med)).toBe(60);
  });

  it("treats regex metacharacters literally", () => {
    // Arrange
    const dotted = room("a.b", "x", "y");
    const literal = room("axb", "x", "y");

    // Act & Assert
    expect(scoreLocally(SPACE_TIERS, "a.b", dotted)).toBe(60);
    expect(scoreLocally(SPACE_TIERS, "a.b", literal)).toBe(0);
  });
});

describe("room ranking inside one building (ADR 0025, D3)", () => {
  const { tiers } = inBuildingSpaceSearch("162" as BuildNo);
  const lecture = room("62101", "강의실", "수선관");
  const named = room("62102", "수선관 세미나실", "수선관");

  it("keeps the code and room-name tiers in the global order and drops the building-name ones", () => {
    // Act & Assert
    expect(tiers.map((tier) => tier.score)).toEqual([60, 50, 30, 20, 5]);
    expect(tiers.flatMap((tier) => tier.paths).filter((path) => path.startsWith("buildingName"))).toEqual([]);
  });

  it("scores a room by its own code and name as the global search does", () => {
    // Act & Assert
    expect(scoreLocally(tiers, "62101", lecture)).toBe(60);
    expect(scoreLocally(tiers, "62", lecture)).toBe(50);
    expect(scoreLocally(tiers, "01", lecture)).toBe(20);
    expect(scoreLocally(tiers, "수선관 세", named)).toBe(30);
    expect(scoreLocally(tiers, "세미나", named)).toBe(5);
  });

  it("gives a room whose own fields lack the building's name no score for it, where the global tiers give 40", () => {
    // Act & Assert
    expect(scoreLocally(SPACE_TIERS, "수선관", lecture)).toBe(40);
    expect(scoreLocally(tiers, "수선관", lecture)).toBe(0);
    expect(scoreLocally(tiers, "수선관", named)).toBe(30);
  });
});

describe("building tiers", () => {
  const b = (displayNo: string, nameKo: string, descKo = "") => ({
    displayNo,
    name: { ko: nameKo, en: "" },
    description: { ko: descKo, en: "" },
  });

  it("ranks exact displayNo above prefix above name above description", () => {
    // Act & Assert
    expect(scoreLocally(BUILDING_TIERS, "27", b("27", "제2공학관27동"))).toBe(50);
    expect(scoreLocally(BUILDING_TIERS, "2", b("27", "제2공학관27동"))).toBe(40);
    expect(scoreLocally(BUILDING_TIERS, "법학", b("2", "법학관"))).toBe(30);
    expect(
      scoreLocally(BUILDING_TIERS, "1999", b("1", "600주년기념관", "1999년 완공")),
    ).toBe(10);
  });

  it("never matches buildNo — 27 must not surface 270/271/272", () => {
    // Act
    const or = buildingKeywordFilter("27").$or as Document[];

    // Assert
    expect(or.some((c) => "buildNo" in c)).toBe(false);
    expect(or).toContainEqual({
      displayNo: { $regex: "^27", $options: "i" },
    });
  });
});

describe("row caps", () => {
  it("sizes the strong cap above the largest building and cuts the weak tail", () => {
    // Assert
    expect(SPACE_SEARCH_LIMIT).toBeGreaterThan(801);
    expect(SPACE_WEAK_LIMIT).toBeLessThanOrEqual(100);
    expect(BUILDING_SEARCH_LIMIT).toBeGreaterThan(78);
    expect(SPACE_STRONG_MIN_SCORE).toBe(50);
  });
});

describe("isFacilityHit", () => {
  const PRINTER_LABEL = { ko: "프린터", en: "Printer" };
  const facility = {
    name: { ko: "인쇄기 1호기", en: "Print Unit #1" },
    category: { ko: "프린트매니저", en: "Print manager" },
    keywords: ["출력", "Scan"],
  } as FacilityDoc;

  it.each([
    ["the Korean name", "1호기"],
    ["the English name, in any case", "print unit"],
    ["the Korean label, which the name lacks", "프린터"],
    ["the English label, in any case", "PRINTER"],
    ["a keyword", "출력"],
    ["a keyword, in any case", "scan"],
  ])("matches %s", (_where, keyword) => {
    // Act & Assert
    expect(isFacilityHit(keyword, facility, PRINTER_LABEL)).toBe(true);
  });

  it.each([
    ["a word only the category holds", "매니저"],
    ["a text no field holds", "카페"],
  ])("does not match %s", (_where, keyword) => {
    // Act & Assert
    expect(isFacilityHit(keyword, facility, PRINTER_LABEL)).toBe(false);
  });

  it("reads a keyword as a literal, never as a pattern", () => {
    // Act & Assert
    expect(isFacilityHit(".", facility, PRINTER_LABEL)).toBe(false);
    expect(isFacilityHit("#1", facility, PRINTER_LABEL)).toBe(true);
  });
});
