// docs/decisions/0022-journey-and-call-spec.md
import { toStopsBetween } from "./bus-departures.rules";

const STOPS = ["a", "b", "c", "d", "e"];

describe("toStopsBetween", () => {
  it.each([
    ["the stops strictly between, in travel order", 0, 4, ["b", "c", "d"]],
    ["none when the alight stop follows the board stop", 1, 2, []],
    ["one when a single stop lies between", 2, 4, ["d"]],
  ])("lists %s", (_case, boardIndex, alightIndex, expected) => {
    // Act & Assert
    expect(toStopsBetween(STOPS, { boardIndex, alightIndex })).toEqual(expected);
  });

  it("leaves out a stop the run passes without stopping", () => {
    // Act & Assert
    expect(toStopsBetween(STOPS, { boardIndex: 0, alightIndex: 4 }, (stop) => stop !== "c")).toEqual(["b", "d"]);
  });
});
