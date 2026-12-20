import { toGroupOperation } from "./bus-live.rules";

describe("ADR 0019 D8: toGroupOperation", () => {
  it.each([
    [[], "noData"],
    [["ended", "ended"], "ended"],
    [["ended", "running"], "running"],
    [["noData", "running"], "running"],
    [["noData", "noData"], "noData"],
    [["ended", "noData"], "noData"],
  ] as const)("stations %j → %s", (operations, expected) => {
    expect(toGroupOperation(operations.map((operation) => ({ operation })))).toBe(expected);
  });
});
