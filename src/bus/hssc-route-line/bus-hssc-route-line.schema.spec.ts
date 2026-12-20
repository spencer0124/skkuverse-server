import { hsscRouteLineFixture } from "../../../__tests__/helpers/bus/hssc-route-line";
import { MIN_ROUTE_LINE_POINTS } from "./bus-hssc-route-line.constants";
import { hsscRouteLineDataset, storedHsscRouteLine } from "./bus-hssc-route-line.schema";
import { escapeRegex } from "../../shared/regex.util";

function messagesOf(raw: unknown): string[] {
  const result = hsscRouteLineDataset.safeParse(raw);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

describe("hsscRouteLineDataset", () => {
  it("passes revision 1 as it is", () => {
    const parsed = hsscRouteLineDataset.parse(hsscRouteLineFixture());

    expect(parsed).toEqual(hsscRouteLineFixture());
    expect(parsed.path).toHaveLength(235);
  });

  it("fails a copy without path", () => {
    expect(messagesOf({})).toEqual([expect.stringMatching(/^path: /)]);
  });

  it("fails a key the dataset does not hold, naming it", () => {
    expect(messagesOf({ ...hsscRouteLineFixture(), color: "003626" })).toEqual([': Unrecognized key: "color"']);
  });

  it.each([
    ["one below the minimum fails", MIN_ROUTE_LINE_POINTS - 1, 1],
    ["the minimum passes", MIN_ROUTE_LINE_POINTS, 0],
  ])("Point count: %s", (_label, count, issueCount) => {
    const path = hsscRouteLineFixture().path.slice(0, count);

    expect(messagesOf({ path })).toHaveLength(issueCount);
  });

  it.each([
    ["a swapped [lat, lng] pair", [37.587807, 126.992374], "path.3.1"],
    ["a longitude past 180", [181, 37.587807], "path.3.0"],
    ["a latitude below -90", [126.992374, -91], "path.3.1"],
  ])("fails %s, naming the position", (_label, position, at) => {
    const line = hsscRouteLineFixture();
    line.path[3] = position as [number, number];

    expect(messagesOf(line)).toEqual([expect.stringMatching(new RegExp(`^${escapeRegex(at)}: `))]);
  });

  it("fails a position of three numbers", () => {
    const line = hsscRouteLineFixture() as { path: number[][] };
    line.path[3] = [126.992374, 37.587807, 40];

    expect(messagesOf(line)).toEqual([expect.stringMatching(/^path\.3: /)]);
  });
});

describe("storedHsscRouteLine", () => {
  it("parses a stored document's revision and data", () => {
    const parsed = storedHsscRouteLine.parse({ revision: 2, data: hsscRouteLineFixture() });

    expect(parsed).toEqual({ revision: 2, data: hsscRouteLineFixture() });
  });

  it.each(["revision", "data"])("fails a stored document without %s", (field) => {
    const doc: Record<string, unknown> = { revision: 2, data: hsscRouteLineFixture() };
    delete doc[field];

    expect(storedHsscRouteLine.safeParse(doc).success).toBe(false);
  });
});
