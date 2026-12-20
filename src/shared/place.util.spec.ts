import { isRootRelativePath } from "./link-target.util";
import { toPlaceAction } from "./place.util";

describe("toPlaceAction (ADR 0022, D4)", () => {
  it.each([
    ["bus_stop", "100000123", "/map?place=bus_stop:100000123"],
    ["bus_stop", "hssc-bus-lot", "/map?place=bus_stop:hssc-bus-lot"],
    ["subway_station", "hyehwa", "/map?place=subway_station:hyehwa"],
    ["skku_building", "1", "/map?place=skku_building:1"],
  ] as const)("routes a %s %s to %s", (kind, id, path) => {
    // Act
    const action = toPlaceAction(kind, id);

    // Assert
    expect(action).toEqual({ actionType: "route", actionValue: path });
    expect(isRootRelativePath(path)).toBe(true);
  });

  it("encodes the id, so a reserved character stays inside the place reference", () => {
    // Act
    const action = toPlaceAction("bus_stop", "a b/c&place=x");

    // Assert
    expect(action).toEqual({ actionType: "route", actionValue: "/map?place=bus_stop:a%20b%2Fc%26place%3Dx" });
  });

  it.each([
    ["bus_stop_area", "hyehwa"],
    ["point", null],
  ] as const)("is null for a %s", (kind, id) => {
    // Act & Assert
    expect(toPlaceAction(kind, id)).toBeNull();
  });

  it.each(["bus_stop", "subway_station", "skku_building"] as const)("is null for a %s with no id", (kind) => {
    // Act & Assert
    expect(toPlaceAction(kind, null)).toBeNull();
  });
});
