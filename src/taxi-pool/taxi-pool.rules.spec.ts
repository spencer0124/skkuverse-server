import { toDuplicatePlaceIdIssues } from "./taxi-pool.rules";

const places = (...ids: string[]) => ({ places: ids.map((id) => ({ id })) });

describe("toDuplicatePlaceIdIssues", () => {
  it.each([
    ["no place", []],
    ["one place", ["nsc-main-gate"]],
    ["places whose ids differ", ["hssc-main-gate", "nsc-main-gate"]],
  ])("finds no issue in %s", (_case, ids) => {
    expect(toDuplicatePlaceIdIssues(places(...ids))).toEqual([]);
  });

  it("finds an id listed twice, at the second place", () => {
    expect(toDuplicatePlaceIdIssues(places("nsc-back-gate", "nsc-side-gate", "nsc-back-gate"))).toEqual([
      { path: ["places", 2, "id"], message: 'duplicate place id "nsc-back-gate"' },
    ]);
  });

  it("finds every repeat of an id, not only the first", () => {
    expect(toDuplicatePlaceIdIssues(places("a", "a", "a")).map((issue) => issue.path)).toEqual([
      ["places", 1, "id"],
      ["places", 2, "id"],
    ]);
  });
});
