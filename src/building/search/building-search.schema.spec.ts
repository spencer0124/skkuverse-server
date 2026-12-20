// docs/decisions/0025-building-detail-floor-labels-and-facilities.md (D3)

import { buildingSearchQuery } from "./building-search.schema";

describe("building search schema", () => {
  it("trims q, rejects a blank one, and reads campus like the list", () => {
    // Act & Assert
    expect(buildingSearchQuery.parse({ q: "  도서 " })).toEqual({ q: "도서", campus: undefined });
    expect(buildingSearchQuery.safeParse({ q: "   " }).success).toBe(false);
    expect(buildingSearchQuery.safeParse({ q: ["a", "b"] }).success).toBe(false);
  });

  it("reads no skkuId as none, and a skkuId as the detail route's :skkuId does", () => {
    // Act & Assert
    expect(buildingSearchQuery.parse({ q: "수선" }).skkuId).toBeUndefined();
    expect(buildingSearchQuery.parse({ q: "수선", skkuId: "27" }).skkuId).toBe(27);
    expect(buildingSearchQuery.parse({ q: "수선", skkuId: "12abc" }).skkuId).toBe(12);
    expect(buildingSearchQuery.parse({ q: "수선", campus: "nsc", skkuId: "27" })).toEqual({ q: "수선", campus: "nsc", skkuId: 27 });
  });

  it.each([["0"], ["-3"], ["abc"], [""], ["9007199254740993"], [["1", "2"]]])("rejects skkuId %j with the detail route's message", (skkuId) => {
    // Act
    const result = buildingSearchQuery.safeParse({ q: "수선", skkuId });

    // Assert
    expect(result.error?.issues.map((issue) => [issue.path, issue.message])).toEqual([[["skkuId"], "skkuId must be a positive integer"]]);
  });

  it("reports a bad campus before a bad skkuId, as the pipe answers the first issue", () => {
    // Act
    const result = buildingSearchQuery.safeParse({ q: "수선", campus: "mars", skkuId: "0" });

    // Assert
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["campus", "skkuId"]);
  });
});
