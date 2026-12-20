import { corridorFixture as storedFixture } from "../../../../__tests__/helpers/bus/bus-lane-corridor";
import { laneCorridorDataset, storedLaneCorridor } from "./bus-eta-lane.schema";

const corridorFixture = (): Record<string, any> => storedFixture();

const issuePaths = (result: { error?: { issues: Array<{ path: PropertyKey[] }> } }) => result.error?.issues.map((issue) => issue.path);

describe("laneCorridorDataset", () => {
  it("accepts revision 1 as it is", () => {
    const fixture = corridorFixture();

    const parsed = laneCorridorDataset.parse(fixture);

    expect(parsed).toEqual(fixture);
  });

  it.each(Object.keys(laneCorridorDataset.shape))("refuses a copy without %s at that field", (field) => {
    const rest = corridorFixture();
    delete rest[field];

    const result = laneCorridorDataset.safeParse(rest);

    expect(result.success).toBe(false);
    expect(issuePaths(result)).toEqual([[field]]);
  });

  it("refuses the lane hours and strategies, which are code, as unknown keys", () => {
    const withCode = { ...corridorFixture(), laneHours: { from: "07:00", to: "21:00" }, strategies: {} };

    const result = laneCorridorDataset.safeParse(withCode);

    expect(result.success).toBe(false);
    expect(result.error!.issues).toEqual([expect.objectContaining({ code: "unrecognized_keys", keys: ["laneHours", "strategies"], path: [] })]);
  });

  it("refuses a malformed corridor, entry and exit and probe route with every issue, each at its path", () => {
    const broken = corridorFixture();
    broken.corridor.centerline[3] = { lat: "37.5", lng: 127.02 };
    broken.corridor.centerline[5] = { lat: 137.5, lng: 127.02 };
    delete broken.corridor.boundaries[1].alongM;
    broken.entryExit.northbound.exit = { lat: 37.5, lng: 227.02 };
    broken.probeRoutes[0].sectOrds.southbound.from = 45.5;
    broken.probeRoutes[1].routeId = "G5000";

    const result = laneCorridorDataset.safeParse(broken);

    expect(result.success).toBe(false);
    expect(issuePaths(result)).toEqual([
      ["corridor", "centerline", 3, "lat"],
      ["corridor", "centerline", 5, "lat"],
      ["corridor", "boundaries", 1, "alongM"],
      ["entryExit", "northbound", "exit", "lng"],
      ["probeRoutes", 0, "sectOrds", "southbound", "from"],
      ["probeRoutes", 1, "routeId"],
    ]);
  });

  it("refuses a centerline of one vertex, one boundary, a negative along-distance and no probe route", () => {
    const broken = corridorFixture();
    broken.corridor.centerline = broken.corridor.centerline.slice(0, 1);
    broken.corridor.boundaries = [{ name: "한남IC", alongM: -1 }];
    broken.probeRoutes = [];

    const result = laneCorridorDataset.safeParse(broken);

    expect(issuePaths(result)).toEqual([
      ["corridor", "centerline"],
      ["corridor", "boundaries", 0, "alongM"],
      ["corridor", "boundaries"],
      ["probeRoutes"],
    ]);
  });
});

describe("storedLaneCorridor", () => {
  it("parses a stored document's revision and data", () => {
    const doc = { revision: 3, data: corridorFixture() };

    const parsed = storedLaneCorridor.parse(doc);

    expect(parsed).toEqual(doc);
  });

  it.each(["revision", "data"])("refuses a stored document without %s", (field) => {
    const doc: Record<string, unknown> = { revision: 1, data: corridorFixture() };
    delete doc[field];

    const result = storedLaneCorridor.safeParse(doc);

    expect(result.success).toBe(false);
    expect(issuePaths(result)).toEqual([[field]]);
  });
});
