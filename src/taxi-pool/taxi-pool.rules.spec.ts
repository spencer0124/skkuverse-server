import { toDuplicateDepartureSpotIdIssues } from "./taxi-pool.rules";

const spots = (...ids: string[]) => ({ departureSpots: ids.map((id) => ({ id })) });

describe("toDuplicateDepartureSpotIdIssues", () => {
  it.each([
    ["no spot", []],
    ["one spot", ["nsc-main-gate"]],
    ["spots whose ids differ", ["hssc-main-gate", "nsc-main-gate"]],
  ])("finds no issue in %s", (_case, ids) => {
    expect(toDuplicateDepartureSpotIdIssues(spots(...ids))).toEqual([]);
  });

  it("finds an id listed twice, at the second spot", () => {
    expect(toDuplicateDepartureSpotIdIssues(spots("nsc-back-gate", "nsc-side-gate", "nsc-back-gate"))).toEqual([
      { path: ["departureSpots", 2, "id"], message: 'duplicate departure spot id "nsc-back-gate"' },
    ]);
  });

  it("finds every repeat of an id, not only the first", () => {
    expect(toDuplicateDepartureSpotIdIssues(spots("a", "a", "a")).map((issue) => issue.path)).toEqual([
      ["departureSpots", 1, "id"],
      ["departureSpots", 2, "id"],
    ]);
  });
});
