/**
 * GET /building/search's query schema: q is trimmed and a blank or repeated q is
 * rejected (the 400 MISSING_QUERY), campus is read like the list's, and the
 * optional skkuId is read like the detail route's `:skkuId` (ADR 0025, D3).
 */
import { buildingSearchQuery } from "./building-search.schema";

describe("building search schema", () => {
  it("trims q, rejects a blank one, and reads campus like the list", () => {
    // Act & Assert
    expect(buildingSearchQuery.parse({ q: "  도서 " })).toEqual({ q: "도서", campus: undefined });
    expect(buildingSearchQuery.safeParse({ q: "   " }).success).toBe(false);
    // A repeated q arrives as an array; it must be a 400 MISSING_QUERY, not reach
    // .trim() and answer 500.
    expect(buildingSearchQuery.safeParse({ q: ["a", "b"] }).success).toBe(false);
  });

  it("reads no skkuId as none, and a skkuId as the detail route's :skkuId does", () => {
    // Act & Assert
    expect(buildingSearchQuery.parse({ q: "수선" }).skkuId).toBeUndefined();
    expect(buildingSearchQuery.parse({ q: "수선", skkuId: "27" }).skkuId).toBe(27);
    // parseInt is the detail route's contract: "12abc" reads as 12.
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
