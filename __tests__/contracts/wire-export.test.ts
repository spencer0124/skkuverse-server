import fs from "fs";
import os from "os";
import path from "path";
import { CacheControl } from "../../src/http/cache-control.decorator";
import { CLOCK, END_CLOCK } from "../../src/notices/schedule/notices-schedule.schema";
import {
  CACHE_CONTROL_FILE,
  cacheControlByRoute,
  controllerCacheControl,
  producedFiles,
  sourceRoutes,
  wireModules,
  wireSchemas,
} from "../helpers/contracts/artifacts";
import {
  PRODUCED_DIR,
  diffProduced,
  driftMessage,
  isEmptyDiff,
  readProduced,
  writeProduced,
} from "../helpers/contracts/produced";

describe("drift check applies as specified", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "contracts-produced-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const write = (name: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  };

  const expected = new Map([
    ["index.json", "{ new }\n"],
    ["a.x.schema.json", "a\n"],
    ["b.y.schema.json", "b\n"],
  ]);

  it("reads only the *.json files directly in the folder", () => {
    write("index.json", "{}\n");
    write("README.md", "notes\n");
    write("fixtures/a.x/case.json", "{}\n");

    const files = readProduced(dir);

    expect([...files]).toEqual([["index.json", "{}\n"]]);
    expect(readProduced(path.join(dir, "absent"))).toEqual(new Map());
  });

  it("names the stale, missing and extra files", () => {
    const actual = new Map([
      ["index.json", "{ old }\n"],
      ["a.x.schema.json", "a\n"],
      ["gone.z.schema.json", "z\n"],
      ["notes.json", "{}\n"],
    ]);

    const diff = diffProduced(expected, actual);

    expect(diff).toEqual({ stale: ["index.json"], missing: ["b.y.schema.json"], extra: ["gone.z.schema.json", "notes.json"] });
    expect(isEmptyDiff(diff)).toBe(false);
    expect(isEmptyDiff(diffProduced(expected, expected))).toBe(true);
  });

  it("rewrites only what differs, deletes an orphaned schema, and leaves fixtures and other files alone", () => {
    write("index.json", "{ old }\n");
    write("a.x.schema.json", "a\n");
    write("gone.z.schema.json", "z\n");
    write("notes.json", "{}\n");
    write("fixtures/gone.z/case.json", '{ "_about": "kept" }\n');
    const untouched = new Date(0);
    fs.utimesSync(path.join(dir, "a.x.schema.json"), untouched, untouched);

    writeProduced(dir, expected, diffProduced(expected, readProduced(dir)));

    expect(diffProduced(expected, readProduced(dir))).toEqual({ stale: [], missing: [], extra: ["notes.json"] });
    expect(fs.statSync(path.join(dir, "a.x.schema.json")).mtime).toEqual(untouched);
    expect(fs.readFileSync(path.join(dir, "fixtures/gone.z/case.json"), "utf8")).toBe('{ "_about": "kept" }\n');
  });

  it("refuses to write into a checkout whose src/private/ holds an overlay", () => {
    const produced = path.join(dir, "contracts/produced");
    fs.mkdirSync(path.join(dir, "src/private"), { recursive: true });

    const exportInto = () => writeProduced(produced, expected, diffProduced(expected, readProduced(produced)));

    expect(exportInto).toThrow("src/private/");
    expect(readProduced(produced)).toEqual(new Map());
  });

  it("points a failure at the stale, missing and extra names and at the export script", () => {
    const message = driftMessage({ stale: ["index.json"], missing: ["b.y.schema.json"], extra: ["notes.json"] });

    expect(message).toMatch(/Stale:\n {2}- index\.json\nMissing:\n {2}- b\.y\.schema\.json\nExtra[^\n]*\n {2}- notes\.json/);
    expect(message).toContain("npm run contracts:export");
  });
});

describe("contracts/produced/", () => {
  it("matches what the .wire files export (CONTRACTS_WRITE=1 rewrites it)", () => {
    const expectedFiles = producedFiles(wireSchemas(wireModules()), sourceRoutes(), controllerCacheControl());
    if (process.env.CONTRACTS_WRITE === "1") {
      writeProduced(PRODUCED_DIR, expectedFiles, diffProduced(expectedFiles, readProduced(PRODUCED_DIR)));
    }

    const diff = diffProduced(expectedFiles, readProduced(PRODUCED_DIR));

    if (!isEmptyDiff(diff)) throw new Error(driftMessage(diff));
    expect(diff).toEqual({ stale: [], missing: [], extra: [] });
  });
});

type JsonSchema = {
  type?: string;
  pattern?: string;
  enum?: string[];
  required?: string[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
};

const produced = (name: string): string => producedFiles(wireSchemas(wireModules()), sourceRoutes(), controllerCacheControl()).get(name)!;
const producedSchema = (id: string): JsonSchema => JSON.parse(produced(`${id}.schema.json`)) as JsonSchema;

describe("the exported building detail", () => {
  const facility = () => producedSchema("building-catalog.buildingDetail").properties!.facilities!.items!;

  it("declares the facility kinds the app pins, other last", () => {
    expect(facility().properties!.kind!.enum).toEqual(["printer", "cafe", "convenienceStore", "store", "atm", "vendingMachine", "aed", "other"]);
  });

  it("declares hasDistinctName as an optional boolean, so a build that predates it still validates a facility", () => {
    expect(facility().properties!.hasDistinctName).toEqual({ type: "boolean" });
    expect(facility().required).not.toContain("hasDistinctName");
    expect(facility().required).toEqual(["id", "kind", "label", "name", "floor", "spaceCd"]);
  });
});

describe("the exported notice schedule", () => {
  const point = (item: JsonSchema, field: string): JsonSchema => item.properties![field]!;
  const item = () => producedSchema("notices.noticeScheduleItemV2");

  it("pins a start time to the clock pattern the stored schedule enforces", () => {
    expect(point(item(), "start").properties!.time!.pattern).toBe(CLOCK.source);
    expect(point(item(), "gaps").items!.properties!.start!.properties!.time!.pattern).toBe(CLOCK.source);
    expect(point(item(), "rdate").items!.properties!.start!.properties!.time!.pattern).toBe(CLOCK.source);
  });

  it("lets only an end time read 24:00", () => {
    expect(point(item(), "end").properties!.time!.pattern).toBe(END_CLOCK.source);
    expect(point(item(), "gaps").items!.properties!.end!.properties!.time!.pattern).toBe(END_CLOCK.source);
    expect(point(item(), "rdate").items!.properties!.end!.properties!.time!.pattern).toBe(END_CLOCK.source);
    expect(new RegExp(point(item(), "end").properties!.time!.pattern!).test("24:00")).toBe(true);
    expect(new RegExp(point(item(), "start").properties!.time!.pattern!).test("24:00")).toBe(false);
  });

  it("keeps time optional on both ends", () => {
    expect(point(item(), "start").required).toEqual(["date"]);
    expect(point(item(), "end").required).toEqual(["date"]);
  });
});

describe("the exported subway arrivals", () => {
  const train = () =>
    producedSchema("subway-arrivals.subwayStationArrivals").properties!.lines!.items!.properties!.directions!.items!.properties!.trains!.items!;

  it("declares trainState as an optional state, so a build that predates it still validates a train", () => {
    expect(train().properties!.trainState).toEqual({ anyOf: [{ type: "string", enum: ["approaching", "arrived", "departed"] }, { type: "null" }] });
    expect(train().required).not.toContain("trainState");
    expect(train().required).toContain("stopsAway");
  });
});

describe("cache-control.json", () => {
  class Sample {
    @CacheControl("public, max-age=60")
    cached(): void {}

    @CacheControl("no-store")
    never(): void {}

    plain(): void {}
  }

  it("maps each decorated route to its exact Cache-Control string, keys sorted, an undecorated route absent", () => {
    const routes = [
      { route: "GET z/never", handler: Sample.prototype.never },
      { route: "GET a/plain", handler: Sample.prototype.plain },
      { route: "GET b/cached", handler: Sample.prototype.cached },
    ];

    const file = cacheControlByRoute(routes);

    expect(Object.entries(file)).toEqual([
      ["GET b/cached", "public, max-age=60"],
      ["GET z/never", "no-store"],
    ]);
  });

  it("refuses two handlers that declare different values for one route", () => {
    const routes = [
      { route: "GET a", handler: Sample.prototype.cached },
      { route: "GET a", handler: Sample.prototype.never },
    ];

    expect(() => cacheControlByRoute(routes)).toThrow("GET a");
  });

  it("is written beside the schemas as contracts/produced/cache-control.json", () => {
    expect(CACHE_CONTROL_FILE).toBe("cache-control.json");
    expect(producedFiles([], [], {}).get(CACHE_CONTROL_FILE)).toBe("{}\n");
    expect(producedFiles([], []).has(CACHE_CONTROL_FILE)).toBe(false);
  });

  it("holds what the controllers declare, the values the app mirrors included", () => {
    const file = JSON.parse(produced(CACHE_CONTROL_FILE)) as Record<string, string>;

    expect(file["GET meals"]).toBe("public, max-age=300, s-maxage=600");
    expect(file["GET meals/cafeterias"]).toBe("public, max-age=300, s-maxage=3600");
    expect(file["GET subway/stations/:stationId/arrivals"]).toBe("private, max-age=5");
    expect(file["GET notices/tabs"]).toBe("private, max-age=3600");
    expect(Object.keys(file)).toEqual([...Object.keys(file)].sort());
    expect(Object.keys(file).filter((route) => route.includes(" internal/") || route.includes(" health"))).toEqual([]);
    const served = new Set(sourceRoutes().map((r) => r.route));
    expect(Object.keys(file).filter((route) => !served.has(route))).toEqual([]);
  });
});
