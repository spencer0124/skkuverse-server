// docs/decisions/0019-bus-live-api.md
import { toGroupOperation } from "./bus-live.rules";

describe("toGroupOperation", () => {
  it.each([
    [[], "noData"],
    [["ended", "ended"], "ended"],
    [["ended", "running"], "running"],
    [["noData", "running"], "running"],
    [["noData", "noData"], "noData"],
    [["ended", "noData"], "noData"],
  ] as const)("stations %j → %s", (operations, expected) => {
    // Act & Assert
    expect(toGroupOperation(operations.map((operation) => ({ operation })))).toBe(expected);
  });
});
