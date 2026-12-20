import path from "node:path";
import { appPlatformGatesDataset } from "../../../src/app-config/app-config.schema";
import { JONGRO_ROUTES, SERVICE_CONFIG } from "../../../src/bus/bus.constants";
import { corridorIssues } from "../../../src/bus/eta/lane/bus-eta-lane.rules";
import { laneCorridorDataset } from "../../../src/bus/eta/lane/bus-eta-lane.schema";
import { toRouteLineIssues } from "../../../src/bus/hssc-route-line/bus-hssc-route-line.rules";
import { hsscRouteLineDataset } from "../../../src/bus/hssc-route-line/bus-hssc-route-line.schema";
import { jongroRouteAttributesDataset } from "../../../src/bus/route-attributes/bus-route-attributes.schema";
import { busStopsDataset } from "../../../src/bus/stops/bus-stops.schema";
import { BusConfigService } from "../../../src/bus/config/bus-config.service";
import { storedJongroRouteDocuments } from "../../helpers/bus/bus-registry";
import { storedJongroRoutePathDocuments } from "../../helpers/bus/bus-route-path";
import { registryDoc7800 } from "../../helpers/bus/topis-7800";
import { fixtureRegistry, fixtureRegistryWithWaveRun } from "../../helpers/miniapps/registry-fixture";
import { SubwayStationsService } from "../../../src/subway/stations/subway-stations.service";
import { SUBWAY_STATIONS } from "../../../src/subway/subway.constants";
import { subwayStationCoordsDataset } from "../../../src/subway/station-coords/subway-station-coords.schema";
import { subwayTopologyDataset } from "../../../src/subway/topology/subway-topology.schema";
import { toTimetableKey } from "../../../src/subway/timetable/subway-timetable.rules";
import { timetableFile } from "../../../src/subway/timetable/subway-timetable.schema";
import { subwayTimetableFixtureFiles } from "../../helpers/subway/timetables";

const { loadCatalog } = require("../../../scripts/lib/datasets/catalog");
const { checkContent, checkData, checkParts } = require("../../../scripts/lib/datasets/checks");
const { buildDocuments, parseTimetableFile } = require("../../../scripts/lib/campus-schedule-file");

const SRC = path.join(__dirname, "../../../src");
const CONFIG = path.join(SRC, "infra/config");
const srcLoader = (relativePath: string): unknown => require(path.join(SRC, relativePath));

const fixture = require("../ui/fixtures/home-layout.dataset.json") as Record<string, unknown>;
const { _about, ...homeLayout } = fixture;
void _about;

function datasetFixture(relativePath: string): Record<string, unknown> {
  const { _about: note, ...data } = structuredClone(require(relativePath)) as Record<string, unknown>;
  void note;
  return data;
}

type Issue = { dataset: string; path: Array<string | number>; message: string };
const issueLines = (issues: Issue[]): string[] => issues.map((issue) => `${issue.dataset}: ${issue.path.join(".")}: ${issue.message}`);

describe("loadCatalog", () => {
  it("accepts revision 1 of the stored home layout with the server's schema", () => {
    const catalog = loadCatalog(srcLoader);

    const result = catalog.datasets["home-layout"].schema.safeParse(homeLayout);

    expect(result.success).toBe(true);
  });

  it("refuses a misspelt key, naming its path", () => {
    const catalog = loadCatalog(srcLoader);
    const layout = structuredClone(homeLayout) as { sections: Array<{ tiles?: Array<Record<string, unknown>> }> };
    const tile = layout.sections[1]!.tiles![0]!;
    tile.actoinType = tile.actionType;
    delete tile.actionType;

    const result = catalog.datasets["home-layout"].schema.safeParse(layout);

    expect(result.success).toBe(false);
    const messages = result.error.issues.map((issue: { path: unknown[]; message: string }) => `${issue.path.join(".")}: ${issue.message}`);
    expect(messages.join("\n")).toContain("sections.1.tiles.0");
    expect(messages.join("\n")).toContain("actoinType");
  });

  it("declares the home layout's checks and its references to the stored mini app registry", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["home-layout"];
    const parsed = entry.schema.parse(homeLayout);
    const registry = catalog.datasets.miniapps.schema.parse(fixtureRegistry());
    const registeredIds: string[] = catalog.datasets.miniapps.idsOf(registry);

    const issues = entry.issuesOf(parsed, { storedOf: (name: string) => (name === "miniapps" ? registry : null) });
    const references = entry.referencesOf(parsed);

    expect(entry.owner).toBe("src/ui/home");
    expect(issues).toEqual([]);
    expect(references.every((ref: { dataset: string }) => ref.dataset === "miniapps")).toBe(true);
    expect(references.every((ref: { id: string }) => registeredIds.includes(ref.id))).toBe(true);
    expect(registeredIds).not.toContain("no-such-miniapp");
  });

  it("never loads src/infra/config", () => {
    let configLoaded = false;

    jest.isolateModules(() => {
      jest.doMock(CONFIG, () => {
        configLoaded = true;
        return {};
      });
      loadCatalog(srcLoader);
    });

    expect(configLoaded).toBe(false);
  });
});

describe("loadCatalog code-held sources", () => {
  const busConfig = new BusConfigService(null as never, null as never, null as never, null as never);
  const servedIds = {
    busGroups: () => busConfig.listGroupIds(),
    subwayStations: () => new SubwayStationsService().listStations().map((station) => station.id),
    busServices: () => Object.keys(SERVICE_CONFIG),
  };

  it.each([
    ["busGroups", "src/bus"],
    ["subwayStations", "src/subway"],
    ["busServices", "src/bus"],
  ] as const)("lists the %s ids the server serves, in its order, owned by %s", (name, owner) => {
    const catalog = loadCatalog(srcLoader);

    const source = catalog.sources[name];

    expect(source.owner).toBe(owner);
    expect(source.ids()).toEqual(servedIds[name]());
    expect(source.ids().length).toBeGreaterThan(0);
  });

  it.each(["busGroups", "subwayStations", "busServices"] as const)("answers has() for every %s id it lists, and no other", (name) => {
    const source = loadCatalog(srcLoader).sources[name];

    expect(source.ids().every((id: string) => source.has(id))).toBe(true);
    expect(source.has("no-such-id")).toBe(false);
    expect(source.has("toString")).toBe(false);
  });

  it("lists the jongroRoutes ids JONGRO_ROUTES holds, in its order, owned by src/bus", () => {
    const source = loadCatalog(srcLoader).sources.jongroRoutes;

    expect(source.owner).toBe("src/bus");
    expect(source.ids()).toEqual(JONGRO_ROUTES.map((route) => route.id));
    expect(source.ids()).toEqual(["jongro02", "jongro07", "jongro08"]);
    expect(source.has("jongro07")).toBe(true);
    expect(source.has("hssc")).toBe(false);
  });

  it("lists the subwayPlatforms ids SUBWAY_STATIONS holds, in its order, owned by src/subway", () => {
    const source = loadCatalog(srcLoader).sources.subwayPlatforms;

    expect(source.owner).toBe("src/subway");
    expect(source.ids()).toEqual(SUBWAY_STATIONS.flatMap((station) => station.platforms.map((platform) => platform.id)));
    expect(source.ids()).toHaveLength(25);
    expect(source.has("S1-4-420")).toBe(true);
    expect(source.has("hyehwa")).toBe(false);
  });

  it("pins today's bus groups and a bus service", () => {
    const { sources } = loadCatalog(srcLoader);

    expect(sources.busGroups.ids()).toEqual(["hssc", "campus", "fasttrack", "commute", "jongro02", "jongro07", "jongro08"]);
    expect(sources.busServices.has("campus-inja")).toBe(true);
  });
});

describe("loadCatalog miniapps", () => {
  type Registry = ReturnType<typeof fixtureRegistry>;

  it("is owned by src/miniapps, has no code-held source, and accepts revision 1 with no issue and no reference, listing its ten ids", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets.miniapps;

    const issues = checkData(catalog, "miniapps", fixtureRegistry(), {});

    expect(entry.owner).toBe("src/miniapps");
    expect(catalog.sources.miniapps).toBeUndefined();
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(fixtureRegistry()))).toEqual([]);
    expect(entry.idsOf(entry.schema.parse(fixtureRegistry()))).toEqual(["inja", "eskara-2026", "timetable", "mukja", "playlist", "booth-box", "hssc", "nsc", "skkuw", "skkuzine"]);
  });

  it("Index entry without a detail: refuses wave-run, naming its index path", () => {
    const catalog = loadCatalog(srcLoader);
    const data: Registry = fixtureRegistryWithWaveRun();
    delete data.details["wave-run"];

    const lines = issueLines(checkData(catalog, "miniapps", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^miniapps: index\.miniApps\.10\.id: .*wave-run/)]);
  });

  it("Owner moved to another mini app: refuses mukja's and playlist's startUrl, naming both paths", () => {
    const catalog = loadCatalog(srcLoader);
    const data: Registry = fixtureRegistry();
    data.details.mukja!.startUrl = "https://mukja.example.com/";
    data.details.playlist!.startUrl = "https://mukja.mini.skkuverse.com/";

    const issues = checkData(catalog, "miniapps", data, {}) as Issue[];

    expect(issues.map((issue) => issue.path.join("."))).toEqual(expect.arrayContaining(["details.mukja.startUrl", "details.playlist.startUrl"]));
    expect(issues.every((issue) => issue.dataset === "miniapps")).toBe(true);
  });

  it("Unlisted first-party host: refuses a start page on wave-run.mini.skkuverse.com, naming its startUrl path", () => {
    const catalog = loadCatalog(srcLoader);
    const data: Registry = fixtureRegistryWithWaveRun();
    data.details["wave-run"]!.startUrl = "https://wave-run.mini.skkuverse.com/";

    const lines = issueLines(checkData(catalog, "miniapps", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^miniapps: details\.wave-run\.startUrl: .*wave-run\.mini\.skkuverse\.com/)]);
  });

  it("Third-party start page: accepts a mini app on another host", () => {
    const catalog = loadCatalog(srcLoader);

    const issues = checkData(catalog, "miniapps", fixtureRegistryWithWaveRun(), {});

    expect(issues).toEqual([]);
  });

  it("Removing a mini app the home layout names: refuses, naming home-layout, the tile's path and the id", () => {
    const catalog = loadCatalog(srcLoader);
    const layout = structuredClone(homeLayout) as { sections: Array<{ type: string; tiles?: Array<Record<string, unknown>> }> };
    const grid = layout.sections.findIndex((section) => section.type === "tile_grid");
    layout.sections[grid]!.tiles!.push({ kind: "miniapp", id: "skkuw" });
    const at = layout.sections[grid]!.tiles!.length - 1;
    const data: Registry = fixtureRegistry();
    data.index.miniApps = data.index.miniApps.filter((entry) => entry.id !== "skkuw");
    delete data.details.skkuw;

    const issues = checkData(catalog, "miniapps", data, { miniapps: fixtureRegistry(), "home-layout": layout });

    expect(issues).toEqual([{ dataset: "home-layout", path: ["sections", grid, "tiles", at, "id"], message: '"skkuw" is no longer in miniapps' }]);
  });
});

describe("loadCatalog ui datasets against the stored miniapps", () => {
  type Layout = { sections: Array<{ type: string; tiles?: Array<Record<string, unknown>> }> };
  const development = () => ({ miniapps: fixtureRegistryWithWaveRun() });
  const production = () => ({ miniapps: fixtureRegistry() });

  function layoutWithWaveRunTile(): { layout: Layout; path: Array<string | number> } {
    const layout = structuredClone(homeLayout) as Layout;
    const grid = layout.sections.findIndex((section) => section.type === "tile_grid");
    const tiles = layout.sections[grid]!.tiles!.filter((tile) => tile.id !== "wave-run");
    tiles.push({ kind: "miniapp", id: "wave-run" });
    layout.sections[grid]!.tiles = tiles;
    return { layout, path: ["sections", grid, "tiles", tiles.length - 1, "id"] };
  }

  it("Development and production registries differ: stores a home layout's wave-run tile in _dev and refuses it in production", () => {
    const catalog = loadCatalog(srcLoader);
    const { layout, path: tilePath } = layoutWithWaveRunTile();

    const toDevelopment = checkData(catalog, "home-layout", layout, development());
    const toProduction = checkData(catalog, "home-layout", layout, production()) as Issue[];

    expect(toDevelopment).toEqual([]);
    expect(toProduction.map((issue) => [issue.dataset, issue.path])).toEqual([["home-layout", tilePath]]);
    expect(toProduction[0]!.message).toContain("wave-run");
  });

  it("Referenced dataset not stored: refuses a home layout's wave-run tile, naming its path and miniapps as not stored", () => {
    const catalog = loadCatalog(srcLoader);
    const { layout, path: tilePath } = layoutWithWaveRunTile();

    const issues = checkData(catalog, "home-layout", layout, {});

    expect(issues).toEqual([{ dataset: "home-layout", path: tilePath, message: '"wave-run" is not in miniapps (no stored dataset)' }]);
  });

  it("Target registered only in development: refuses a banner targeting wave-run in production, naming its actionValue path", () => {
    const catalog = loadCatalog(srcLoader);
    const banners = datasetFixture("../ui/fixtures/campus-banners.dataset.json") as { items: Array<Record<string, unknown>> };
    banners.items[2] = { ...banners.items[2], actionType: "miniapp", actionValue: "wave-run/entry" };

    const toDevelopment = checkData(catalog, "campus-banners", banners, development());
    const toProduction = issueLines(checkData(catalog, "campus-banners", banners, production()));
    const toNone = issueLines(checkData(catalog, "campus-banners", banners, {}));

    expect(toDevelopment).toEqual([]);
    expect(toProduction).toEqual([expect.stringMatching(/^campus-banners: items\.2\.actionValue: .*wave-run/)]);
    expect(toNone).toEqual(['campus-banners: items.2.actionValue: "wave-run" is not in miniapps (no stored dataset)']);
  });

  it("Link to a mini app the target database lacks: refuses a transit link to wave-run, naming its path", () => {
    const catalog = loadCatalog(srcLoader);
    const layout = datasetFixture("../ui/fixtures/transit-layout.dataset.json") as { sections: Array<{ items: Array<Record<string, unknown>> }> };
    layout.sections[0]!.items.push({ kind: "link", id: "wave", title: { ko: "웨이브" }, icon: { type: "taxi", color: "FFB300", text: { ko: "W" } }, actionType: "miniapp", actionValue: "wave-run" });

    const toDevelopment = checkData(catalog, "transit-layout", layout, development());
    const toProduction = issueLines(checkData(catalog, "transit-layout", layout, production()));
    const toNone = issueLines(checkData(catalog, "transit-layout", layout, {}));

    expect(toDevelopment).toEqual([]);
    expect(toProduction).toEqual([expect.stringMatching(/^transit-layout: sections\.0\.items\.2\.actionValue: .*wave-run/)]);
    expect(toNone).toEqual(['transit-layout: sections.0.items.2.actionValue: "wave-run" is not in miniapps (no stored dataset)']);
  });
});

describe("loadCatalog campus-banners", () => {
  const banners = () => datasetFixture("../ui/fixtures/campus-banners.dataset.json") as { items: Array<Record<string, unknown>> };

  it("is owned by src/ui/campus and accepts revision 1 with no issue and no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["campus-banners"];

    const issues = checkData(catalog, "campus-banners", banners(), {});

    expect(entry.owner).toBe("src/ui/campus");
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(banners()))).toEqual([]);
  });

  it("refuses a banner whose miniapp target is unregistered, naming its actionValue path and the id", () => {
    const catalog = loadCatalog(srcLoader);
    const data = banners();
    data.items[2] = { ...data.items[2], actionType: "miniapp", actionValue: "no-such-miniapp/entry" };

    const lines = issueLines(checkData(catalog, "campus-banners", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^campus-banners: items\.2\.actionValue: .*no-such-miniapp/)]);
  });

  it("refuses an image off the media bucket, naming its imageUrl path", () => {
    const catalog = loadCatalog(srcLoader);
    const data = banners();
    data.items[0] = { ...data.items[0], imageUrl: "https://evil.com/a.webp" };

    const lines = issueLines(checkData(catalog, "campus-banners", data, {}));

    expect(lines).toEqual(["campus-banners: items.0.imageUrl: must be an object on the media bucket"]);
  });
});

describe("loadCatalog transit-layout", () => {
  type Section = { id: string; items: Array<Record<string, unknown>> };
  const layout = () => datasetFixture("../ui/fixtures/transit-layout.dataset.json") as { sections: Section[] };

  it("is owned by src/ui/transit and accepts revision 1 against the checkout's bus groups, stations and registry", () => {
    const catalog = loadCatalog(srcLoader);

    const issues = checkData(catalog, "transit-layout", layout(), {});

    expect(catalog.datasets["transit-layout"].owner).toBe("src/ui/transit");
    expect(issues).toEqual([]);
  });

  it("New bus group not placed: refuses a layout without jongro08, naming the unplaced group", () => {
    const catalog = loadCatalog(srcLoader);
    const data = layout();
    const hssc = data.sections.find((section) => section.id === "hssc")!;
    hssc.items = hssc.items.filter((item) => item.groupId !== "jongro08");

    const lines = issueLines(checkData(catalog, "transit-layout", data, {}));

    expect(lines).toEqual(['transit-layout: sections: bus group "jongro08" is not placed']);
  });

  it("Unknown group: refuses a placed nope group, naming the item's path and nope", () => {
    const catalog = loadCatalog(srcLoader);
    const data = layout();
    data.sections[0]!.items.push({ kind: "bus", groupId: "nope" });

    const lines = issueLines(checkData(catalog, "transit-layout", data, {}));

    expect(lines).toEqual(['transit-layout: sections.0.items.2.groupId: "nope" is not a bus group']);
  });

  it("Station placed twice: refuses subway:hyehwa in two sections, naming the second placement", () => {
    const catalog = loadCatalog(srcLoader);
    const data = layout();
    data.sections[2]!.items.push({ kind: "subway", stationId: "hyehwa" });

    const lines = issueLines(checkData(catalog, "transit-layout", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^transit-layout: sections\.2\.items\.3: item "subway:hyehwa" is placed more than once$/)]);
  });

  it("lists its bus group, station and mini app references against the code-held sources", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["transit-layout"];

    const references = entry.referencesOf(entry.schema.parse(layout())) as Array<{ dataset: string; id: string }>;

    expect(new Set(references.map((reference) => reference.dataset))).toEqual(new Set(["busGroups", "subwayStations"]));
    expect(references.every((reference) => catalog.sources[reference.dataset].has(reference.id))).toBe(true);
  });
});

describe("loadCatalog map-layer-sets", () => {
  const layerSets = () => datasetFixture("../map/fixtures/map-layer-sets.dataset.json") as { layerSets: Array<Record<string, any>> };

  it("is owned by src/map/layer-set and accepts revision 1 with no issue and no reference, naming its sets", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["map-layer-sets"];

    const issues = checkData(catalog, "map-layer-sets", layerSets(), {});

    expect(issues).toEqual([]);
    expect(entry.owner).toBe("src/map/layer-set");
    expect(entry.referencesOf(entry.schema.parse(layerSets()))).toEqual([]);
    expect(entry.idsOf(entry.schema.parse(layerSets()))).toEqual(["eskara-2026"]);
  });

  it("Chip names an unknown layer: refuses the set, naming its index, the chip and the id", () => {
    const catalog = loadCatalog(srcLoader);
    const data = layerSets();
    data.layerSets[0]!.chips[0].layerIds = ["nope"];

    const lines = issueLines(checkData(catalog, "map-layer-sets", data, {}));

    expect(lines).toEqual(['map-layer-sets: layerSets.0.chips: chip "eskara26_view_bar": "nope" is not a layer']);
  });

  it("Two sets share an id: refuses the push, naming the second one's path", () => {
    const catalog = loadCatalog(srcLoader);
    const data = layerSets();
    data.layerSets.push(structuredClone(data.layerSets[0]!));

    const lines = issueLines(checkData(catalog, "map-layer-sets", data, {}));

    expect(lines).toEqual(['map-layer-sets: layerSets.1.layerSetId: repeats the layer set "eskara-2026" of layerSets[0]']);
  });
});

describe("loadCatalog bus-service-notices", () => {
  const notices = () => datasetFixture("../bus/fixtures/bus-service-notices.dataset.json") as { services: Record<string, any> };

  it("is owned by src/bus/schedule-content and accepts revision 1, naming each service as a busServices reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["bus-service-notices"];

    const issues = checkData(catalog, "bus-service-notices", notices(), {});

    expect(issues).toEqual([]);
    expect(entry.owner).toBe("src/bus/schedule-content");
    expect(entry.referencesOf(entry.schema.parse(notices())).map((ref: { dataset: string; id: string }) => `${ref.dataset}:${ref.id}`)).toEqual(
      Object.keys(SERVICE_CONFIG).map((serviceId) => `busServices:${serviceId}`),
    );
  });

  it("Unknown service: refuses notices for campus-jaja, naming its path and the id", () => {
    const catalog = loadCatalog(srcLoader);
    const data = notices();
    data.services["campus-jaja"] = { notices: [{ style: "info", text: "공지" }], suspend: null };

    const lines = issueLines(checkData(catalog, "bus-service-notices", data, {}));

    expect(lines).toEqual(['bus-service-notices: services.campus-jaja: "campus-jaja" is not in busServices']);
  });

  it("Suspension out of order: refuses it, naming its until path", () => {
    const catalog = loadCatalog(srcLoader);
    const data = notices();
    data.services["campus-inja"].suspend = { from: "2027-02-28", until: "2026-12-21" };

    const lines = issueLines(checkData(catalog, "bus-service-notices", data, {}));

    expect(lines).toEqual(["bus-service-notices: services.campus-inja.suspend.until: until must not be before from"]);
  });
});

describe("loadCatalog skku-rest-days", () => {
  const restDays = () => datasetFixture("../calendar/fixtures/skku-rest-days.dataset.json") as Record<string, string>;

  it("is owned by src/calendar and accepts revision 1 with no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["skku-rest-days"];

    const issues = checkData(catalog, "skku-rest-days", restDays(), {});

    expect(issues).toEqual([]);
    expect(entry.owner).toBe("src/calendar");
    expect(entry.referencesOf(entry.schema.parse(restDays()))).toEqual([]);
  });

  it("Day that is not on the calendar: refuses the key 02-30, naming it", () => {
    const catalog = loadCatalog(srcLoader);

    const lines = issueLines(checkData(catalog, "skku-rest-days", { ...restDays(), "02-30": "휴일" }, {}));

    expect(lines).toEqual(["skku-rest-days: 02-30: must be a calendar MM-DD or a calendar YYYY-MM-DD from 1900 to 2999"]);
  });
});

describe("loadCatalog bus-lane-corridor", () => {
  const corridor = () => datasetFixture("../bus/fixtures/bus-lane-corridor.dataset.json") as { corridor: { boundaries: Array<{ alongM: number }> }; probeRoutes: unknown[] };

  it("is owned by src/bus/eta/lane, takes laneCorridorDataset and corridorIssues, and accepts revision 1 with no issue and no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["bus-lane-corridor"];

    const issues = checkData(catalog, "bus-lane-corridor", corridor(), {});

    expect(entry.owner).toBe("src/bus/eta/lane");
    expect(entry.schema).toBe(laneCorridorDataset);
    expect(entry.issuesOf).toBe(corridorIssues);
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(corridor()))).toEqual([]);
  });

  it("Boundary past the end: refuses a last boundary 500 m past the centerline's end, naming that boundary's path", () => {
    const catalog = loadCatalog(srcLoader);
    const data = corridor();
    data.corridor.boundaries[8]!.alongM += 500;

    const lines = issueLines(checkData(catalog, "bus-lane-corridor", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^bus-lane-corridor: corridor\.boundaries\.8\.alongM: "신갈JC" must be at the centerline's end/)]);
  });

  it("Probe route listed twice: refuses 200000205 listed again, naming the second entry's routeId", () => {
    const catalog = loadCatalog(srcLoader);
    const data = corridor();
    data.probeRoutes.push(structuredClone(data.probeRoutes[0]));

    const lines = issueLines(checkData(catalog, "bus-lane-corridor", data, {}));

    expect(lines).toEqual(["bus-lane-corridor: probeRoutes.3.routeId: 8800: route 200000205 is listed twice"]);
  });

  it("refuses the lane hours, which are code, as a key the dataset does not hold", () => {
    const catalog = loadCatalog(srcLoader);

    const lines = issueLines(checkData(catalog, "bus-lane-corridor", { ...corridor(), laneHours: { from: "07:00", to: "21:00" } }, {}));

    expect(lines).toEqual([expect.stringMatching(/^bus-lane-corridor: : .*laneHours/)]);
  });
});

describe("loadCatalog hssc-route-line", () => {
  type Line = { path: number[][] };
  const routeLine = () => datasetFixture("../bus/fixtures/hssc-route-line.dataset.json") as Line;

  it("is owned by src/bus/hssc-route-line, takes hsscRouteLineDataset and toRouteLineIssues, and accepts revision 1 with no issue and no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["hssc-route-line"];

    const issues = checkData(catalog, "hssc-route-line", routeLine(), {});

    expect(entry.owner).toBe("src/bus/hssc-route-line");
    expect(entry.schema).toBe(hsscRouteLineDataset);
    expect(entry.issuesOf).toBe(toRouteLineIssues);
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(routeLine()))).toEqual([]);
  });

  it("Open loop: refuses the line without its closing point, naming the last point", () => {
    const catalog = loadCatalog(srcLoader);
    const data = routeLine();
    data.path.pop();

    const lines = issueLines(checkData(catalog, "hssc-route-line", data, {}));

    expect(lines).toEqual(["hssc-route-line: path.233: the line is a loop: its last point must repeat its first, [126.992374, 37.587807]"]);
  });

  it("Swapped pair: refuses a point given as [lat, lng], naming it", () => {
    const catalog = loadCatalog(srcLoader);
    const data = routeLine();
    data.path[5] = [data.path[5]![1]!, data.path[5]![0]!];

    const lines = issueLines(checkData(catalog, "hssc-route-line", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^hssc-route-line: path\.5\.1: /)]);
  });
});

describe("loadCatalog jongro-route-attributes", () => {
  type Attributes = { routes: Record<string, Record<string, unknown>> };
  const attributes = () => datasetFixture("../bus/fixtures/jongro-route-attributes.dataset.json") as Attributes;

  it("is owned by src/bus/route-attributes, takes jongroRouteAttributesDataset, and accepts revision 1 with no issue and no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["jongro-route-attributes"];

    const issues = checkData(catalog, "jongro-route-attributes", attributes(), {});

    expect(entry.owner).toBe("src/bus/route-attributes");
    expect(entry.schema).toBe(jongroRouteAttributesDataset);
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(attributes()))).toEqual([]);
  });

  it("Seat count zero: refuses seatCount 0 for jongro07, naming routes.jongro07.seatCount", () => {
    const catalog = loadCatalog(srcLoader);
    const data = attributes();
    data.routes.jongro07!.seatCount = 0;

    const lines = issueLines(checkData(catalog, "jongro-route-attributes", data, {}));

    expect(lines).toEqual(["jongro-route-attributes: routes.jongro07.seatCount: required positive integer"]);
  });

  it("Route missing: refuses attributes holding jongro02 and jongro07 only, naming jongro08 as missing", () => {
    const catalog = loadCatalog(srcLoader);
    const data = attributes();
    delete data.routes.jongro08;

    const lines = issueLines(checkData(catalog, "jongro-route-attributes", data, {}));

    expect(lines).toEqual(['jongro-route-attributes: routes.jongro08: missing: the checked-out code serves "jongro08", so it needs attributes']);
  });

  it("Missing seat count: refuses jongro08 without a seat count, naming jongro08", () => {
    const catalog = loadCatalog(srcLoader);
    const data = attributes();
    delete data.routes.jongro08!.seatCount;

    const lines = issueLines(checkData(catalog, "jongro-route-attributes", data, {}));

    expect(lines).toEqual(["jongro-route-attributes: routes.jongro08.seatCount: Invalid input: expected number, received undefined"]);
  });

  it("refuses attributes for a route the checkout does not serve, naming it", () => {
    const catalog = loadCatalog(srcLoader);
    const data = attributes();
    data.routes.jongro13 = structuredClone(data.routes.jongro07!);

    const lines = issueLines(checkData(catalog, "jongro-route-attributes", data, {}));

    expect(lines).toEqual(['jongro-route-attributes: routes.jongro13: "jongro13" is not a route the checked-out code serves']);
  });
});

describe("loadCatalog app-platform-gates", () => {
  const gates = () => datasetFixture("../app-config/fixtures/app-platform-gates.dataset.json") as Record<string, Record<string, unknown>>;

  it("is owned by src/app-config, takes appPlatformGatesDataset, and accepts the production gates with no issue and no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["app-platform-gates"];

    const issues = checkData(catalog, "app-platform-gates", gates(), {});

    expect(entry.owner).toBe("src/app-config");
    expect(entry.schema).toBe(appPlatformGatesDataset);
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(gates()))).toEqual([]);
  });

  it("refuses a two-part minVersion and an Android minOsVersion given as an iOS version, naming each", () => {
    const catalog = loadCatalog(srcLoader);
    const data = gates();
    data.ios!.minVersion = "3.6";
    data.android!.minOsVersion = "7.0";

    const lines = issueLines(checkData(catalog, "app-platform-gates", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^app-platform-gates: ios\.minVersion: /), expect.stringMatching(/^app-platform-gates: android\.minOsVersion: /)]);
  });
});

describe("loadCatalog subway-station-coords", () => {
  type Coords = { stations: Record<string, Record<string, unknown>> };
  const coords = () => datasetFixture("../subway/fixtures/subway-station-coords.dataset.json") as Coords;

  it("is owned by src/subway/station-coords, takes subwayStationCoordsDataset, and accepts revision 1 with no issue and no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["subway-station-coords"];

    const issues = checkData(catalog, "subway-station-coords", coords(), {});

    expect(entry.owner).toBe("src/subway/station-coords");
    expect(entry.schema).toBe(subwayStationCoordsDataset);
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(coords()))).toEqual([]);
  });

  it("Station missing: refuses coords without dogok, naming it as missing", () => {
    const catalog = loadCatalog(srcLoader);
    const data = coords();
    delete data.stations.dogok;

    const lines = issueLines(checkData(catalog, "subway-station-coords", data, {}));

    expect(lines).toEqual(['subway-station-coords: stations.dogok: missing: the checked-out code serves "dogok", so it needs coords']);
  });

  it("refuses coords for a station the checkout does not serve, naming it", () => {
    const catalog = loadCatalog(srcLoader);
    const data = coords();
    data.stations.suwon = { lat: 37.266, lng: 127.0 };

    const lines = issueLines(checkData(catalog, "subway-station-coords", data, {}));

    expect(lines).toEqual(['subway-station-coords: stations.suwon: "suwon" is not a station the checked-out code serves']);
  });

  it("Swapped point: refuses hyehwa's lat and lng swapped, naming the station", () => {
    const catalog = loadCatalog(srcLoader);
    const data = coords();
    data.stations.hyehwa = { lat: 127.001844, lng: 37.582336 };

    const lines = issueLines(checkData(catalog, "subway-station-coords", data, {}));

    expect(lines).toEqual(["subway-station-coords: stations.hyehwa: must be { lat, lng } inside South Korea (lat 33 to 39, lng 124 to 132)"]);
  });
});

describe("loadCatalog subway-topology", () => {
  type Topology = { platforms: Record<string, Record<string, any>>; neighbors: Record<string, Record<string, unknown>> };
  type Files = Array<{ file: string; data: any }>;
  const topology = () => datasetFixture("../subway/fixtures/subway-topology.dataset.json") as Topology;
  const timetableFiles = (): Files => subwayTimetableFixtureFiles().map(({ file, table }) => ({ file, data: table }));
  const storedTimetables = (files: Files = timetableFiles()) => ({
    "subway-timetables": { parts: files.map(({ file, data }) => ({ key: file.replace(/\.json$/, ""), data })) },
  });

  it("is owned by src/subway/topology, takes subwayTopologyDataset, and accepts revision 1 with no issue and no reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["subway-topology"];

    const issues = checkData(catalog, "subway-topology", topology(), storedTimetables());

    expect(entry.owner).toBe("src/subway/topology");
    expect(entry.schema).toBe(subwayTopologyDataset);
    expect(issues).toEqual([]);
    expect(entry.referencesOf(entry.schema.parse(topology()))).toEqual([]);
  });

  it("reads the stored subway-timetables, the only dataset whose parts its check needs", () => {
    const { reads } = loadCatalog(srcLoader).datasets["subway-topology"];

    expect(reads).toEqual(["subway-timetables"]);
  });

  it("Tables stored without a station: refuses revision 1 when the target's stored line 4 tables skip S1-4-419, the routes read from them", () => {
    const catalog = loadCatalog(srcLoader);
    const withoutS14419 = timetableFiles().map(({ file, data }) =>
      file.startsWith("S1-4-")
        ? {
            file,
            data: {
              ...data,
              stations: data.stations.filter((id: string) => id !== "S1-4-419"),
              trains: data.trains.map((train: any) => ({ ...train, stops: train.stops.filter((stop: any) => stop.station !== "S1-4-419") })),
            },
          }
        : { file, data },
    );

    const lines = issueLines(checkData(catalog, "subway-topology", topology(), storedTimetables(withoutS14419)));

    expect(lines).toContainEqual(expect.stringMatching(/^subway-topology: platforms\.S1-4-420\.down\.upstreamPlatformIds: .*\["S1-4-418","S1-4-417","S1-4-416"\]/));
    expect(lines.every((line) => ["S1-4-420", "S1-4-433", "KR-4-443"].some((id) => line.startsWith(`subway-topology: platforms.${id}.`)))).toBe(true);
  });

  it("No stored timetables: refuses revision 1, naming subway-timetables, when the target stores none it can read", () => {
    const catalog = loadCatalog(srcLoader);
    const unparsable = storedTimetables();
    unparsable["subway-timetables"].parts[0]!.data.trains[0].trainNo = "K602";

    const lines = [{}, unparsable].map((stored) => issueLines(checkData(catalog, "subway-topology", topology(), stored)));

    const refusal = "subway-topology: subway-timetables: no stored subway-timetables this checkout can read, so the routes were not checked: push subway-timetables first";
    expect(lines).toEqual([[refusal], [refusal]]);
  });

  it("Platform added in code: refuses a topology without S1-2-222, naming it as unplaced", () => {
    const catalog = loadCatalog(srcLoader);
    const data = topology();
    delete data.platforms["S1-2-222"];

    const lines = issueLines(checkData(catalog, "subway-topology", data, {}));

    expect(lines).toEqual(['subway-topology: platforms.S1-2-222: platform "S1-2-222" is unplaced: the checked-out code serves it, so it needs directions']);
  });

  it("Unknown platform: refuses an entry for S1-9-999, naming its path", () => {
    const catalog = loadCatalog(srcLoader);
    const data = topology();
    data.platforms["S1-9-999"] = structuredClone(data.platforms["S1-4-420"]!);

    const lines = issueLines(checkData(catalog, "subway-topology", data, {}));

    expect(lines).toEqual(['subway-topology: platforms.S1-9-999: "S1-9-999" is not a platform the checked-out code serves']);
  });

  it("Watched stop on another line: refuses S1-3-330 among S1-4-420's watched platforms, naming the path and both lines", () => {
    const catalog = loadCatalog(srcLoader);
    const data = topology();
    data.platforms["S1-4-420"]!.up.watchedPlatformIds.push("S1-3-330");

    const lines = issueLines(checkData(catalog, "subway-topology", data, {}));

    expect(lines).toEqual(['subway-topology: platforms.S1-4-420.up.watchedPlatformIds.25: "S1-3-330" is on line "3", not "4"']);
  });

  it("Upstream reordered: refuses 혜화 down's second and third upstream platforms swapped, naming the direction's list and the route's order", () => {
    const catalog = loadCatalog(srcLoader);
    const data = topology();
    const ids = data.platforms["S1-4-420"]!.down.upstreamPlatformIds;
    [ids[1], ids[2]] = [ids[2], ids[1]];

    const lines = issueLines(checkData(catalog, "subway-topology", data, storedTimetables()));

    expect(lines).toEqual([expect.stringMatching(/^subway-topology: platforms\.S1-4-420\.down\.upstreamPlatformIds: .*\["S1-4-419","S1-4-418","S1-4-417"\]/)]);
  });

  it("Watched platform dropped with its neighbor: refuses 성균관대 down without 회기 (KR-1-123), naming the stop the tracker follows", () => {
    const catalog = loadCatalog(srcLoader);
    const data = topology();
    for (const id of ["KR-1-P153", "KR-1-P149", "S1-1-154"]) data.platforms[id]!.down.watchedPlatformIds.pop();
    delete data.neighbors["KR-1-123"];

    const lines = issueLines(checkData(catalog, "subway-topology", data, storedTimetables()));

    expect(lines).toContainEqual(expect.stringMatching(/^subway-topology: platforms\.KR-1-P153\.down: "KR-1-123" .*neither a served platform nor a neighbor$/));
  });

  it("refuses four upstream platforms with the server's schema, naming the direction's list", () => {
    const catalog = loadCatalog(srcLoader);
    const data = topology();
    data.platforms["KR-1-P153"]!.up.upstreamPlatformIds.push("KR-1-1716");

    const lines = issueLines(checkData(catalog, "subway-topology", data, {}));

    expect(lines).toEqual([expect.stringMatching(/^subway-topology: platforms\.KR-1-P153\.up\.upstreamPlatformIds: /)]);
  });
});

describe("loadCatalog subway-timetables", () => {
  type Files = Array<{ file: string; data: any }>;
  const files = (): Files => subwayTimetableFixtureFiles().map(({ file, table }) => ({ file, data: table }));

  it("is owned by src/subway/timetable and stores parts with timetableFile, keyed by toTimetableKey, summarized by source and train count", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["subway-timetables"];
    const table = files()[0]!.data;

    const summary = entry.parts.summaryOf(timetableFile.parse(table));

    expect(entry.owner).toBe("src/subway/timetable");
    expect(entry.parts.schema).toBe(timetableFile);
    expect(entry.parts.keyOf).toBe(toTimetableKey);
    expect(summary).toEqual({ source: table.source, trainCount: table.trains.length });
    expect(entry.referencesOf([])).toEqual([]);
  });

  it("accepts the 18 tables of the fixture with no issue, one part per key in key order", () => {
    const catalog = loadCatalog(srcLoader);

    const checked = checkParts(catalog, "subway-timetables", files(), {});

    expect(checked.issues).toEqual([]);
    expect(checked.parts.map((part: { key: string }) => part.key)).toEqual(files().map(({ file }) => file.replace(/\.json$/, "")).sort());
  });

  it("Seoul Metro changes line 2: describes a changed table by its trains added and removed, a moved train as both", () => {
    const entry = loadCatalog(srcLoader).datasets["subway-timetables"];
    const was = timetableFile.parse(files().find(({ file }) => file === "S1-2-weekday.json")!.data);
    const [moved, dropped, ...kept] = was.trains;
    const is = { ...was, trains: [{ ...moved!, stops: moved!.stops.map((stop) => ({ ...stop, arr: stop.arr && stop.arr + 60 })) }, ...kept] };

    const changes = entry.parts.changesOf(was, is);

    expect(changes).toEqual([`trains +1 -2 (added ${moved!.trainNo}; removed ${moved!.trainNo}, ${dropped!.trainNo})`]);
  });

  it("describes an unchanged train list as no train change", () => {
    const entry = loadCatalog(srcLoader).datasets["subway-timetables"];
    const was = timetableFile.parse(files()[0]!.data);

    const changes = entry.parts.changesOf(was, { ...was, source: { ...was.source, revision: "2026-11-01" } });

    expect(changes).toEqual(["trains unchanged"]);
  });

  it("Missing Saturday table: refuses a push without S1-4-saturday, naming S1-4-420 saturday", () => {
    const catalog = loadCatalog(srcLoader);
    const withoutSaturday = files().filter(({ file }) => file !== "S1-4-saturday.json");

    const lines = issueLines(checkParts(catalog, "subway-timetables", withoutSaturday, {}).issues);

    expect(lines).toEqual(["subway-timetables: S1-4-saturday: no table for S1-4-420 saturday, S1-4-433 saturday, KR-4-443 saturday"]);
  });

  it("Malformed train number: refuses a table holding K602, naming the table and the train's path", () => {
    const catalog = loadCatalog(srcLoader);
    const tables = files();
    tables.find(({ file }) => file === "KR-1-weekday.json")!.data.trains[2].trainNo = "K602";

    const lines = issueLines(checkParts(catalog, "subway-timetables", tables, {}).issues);

    expect(lines).toEqual([expect.stringMatching(/^subway-timetables: KR-1-weekday\.json\.trains\.2\.trainNo: /)]);
  });

  it("Train outside the service window: refuses a KR-1-weekday table whose train reaches KR-1-P153 at 04:59, naming the table, platform and train", () => {
    const catalog = loadCatalog(srcLoader);
    const tables = files();
    const weekday = tables.find(({ file }) => file === "KR-1-weekday.json")!.data;
    const early = weekday.trains.find((train: any) => train.stops.some((stop: any) => stop.station === "KR-1-P153"));
    early.stops = early.stops.map((stop: any) => (stop.station === "KR-1-P153" ? { ...stop, arr: 17940, dep: 17970 } : stop));

    const checked = checkParts(catalog, "subway-timetables", tables, {});

    expect(issueLines(checked.issues)).toEqual([`subway-timetables: KR-1-weekday.KR-1-P153: 2 stop time(s) outside the service window: ${early.trainNo} 17940 s, ${early.trainNo} 17970 s`]);
    expect(checked.parts).toEqual([]);
    expect(issueLines(checked.warnings).filter((line) => line.includes("service window"))).toEqual([]);
  });

  it("Duplicate table: refuses two tables for 1호선 weekdays, naming both", () => {
    const catalog = loadCatalog(srcLoader);
    const tables = files();
    const weekday = tables.find(({ file }) => file === "KR-1-weekday.json")!;
    tables.push({ file: "korail-1-weekday.json", data: structuredClone(weekday.data) });

    const lines = issueLines(checkParts(catalog, "subway-timetables", tables, {}).issues);

    expect(lines).toEqual(['subway-timetables: KR-1-weekday: key "KR-1-weekday" is in more than one part: KR-1-weekday.json, korail-1-weekday.json']);
  });
});

describe("loadCatalog subway-timetables against the stored subway-topology", () => {
  type Files = Array<{ file: string; data: any }>;
  const files = (): Files => subwayTimetableFixtureFiles().map(({ file, table }) => ({ file, data: table }));
  const stored = () => ({ "subway-topology": datasetFixture("../subway/fixtures/subway-topology.dataset.json") });
  const withoutS14419 = (): Files =>
    files().map(({ file, data }) =>
      file.startsWith("S1-4-")
        ? {
            file,
            data: {
              ...data,
              stations: data.stations.filter((id: string) => id !== "S1-4-419"),
              trains: data.trains.map((train: any) => ({ ...train, stops: train.stops.filter((stop: any) => stop.station !== "S1-4-419") })),
            },
          }
        : { file, data },
    );

  it("accepts the fixture against revision 1 of the topology with no issue and no warning", () => {
    const catalog = loadCatalog(srcLoader);

    const checked = checkParts(catalog, "subway-timetables", files(), stored());

    expect(checked.issues).toEqual([]);
    expect(checked.warnings).toEqual([]);
  });

  it("warns, and does not refuse, when the tables' routes disagree with the stored topology", () => {
    const catalog = loadCatalog(srcLoader);

    const checked = checkParts(catalog, "subway-timetables", withoutS14419(), stored());

    expect(checked.issues).toEqual([]);
    expect(checked.parts).toHaveLength(18);
    const lines = issueLines(checked.warnings);
    expect(lines.filter((line) => line.startsWith("subway-timetables: subway-topology.platforms.S1-4-420."))).toHaveLength(3);
    expect(lines).toContainEqual(expect.stringMatching(/^subway-timetables: subway-topology\.platforms\.S1-4-420\.down\.upstreamPlatformIds: .*\["S1-4-418","S1-4-417","S1-4-416"\]/));
  });

  it("warns of a station skipped between the stops the tracker follows, in each line 4 table", () => {
    const catalog = loadCatalog(srcLoader);

    const lines = issueLines(checkParts(catalog, "subway-timetables", withoutS14419(), stored()).warnings);

    expect(lines).toEqual(
      expect.arrayContaining(
        ["weekday", "saturday", "holiday"].map((dayType) => `subway-timetables: S1-4-${dayType}.S1-4-420.down: the tracked stops skip a station between S1-4-418 and S1-4-420`),
      ),
    );
  });

  it("warns that the routes went unchecked when the target stores no topology", () => {
    const catalog = loadCatalog(srcLoader);

    const checked = checkParts(catalog, "subway-timetables", files(), {});

    expect(checked.issues).toEqual([]);
    expect(issueLines(checked.warnings)).toEqual(["subway-timetables: subway-topology: no stored subway-topology, so the tables' routes were not checked against it"]);
  });
});

describe("loadCatalog bus-stops", () => {
  const stops = () => datasetFixture("../bus/fixtures/bus-stops.dataset.json") as Record<string, any>;

  it("is owned by src/bus/stops, takes busStopsDataset, and accepts revision 1 with no issue", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["bus-stops"];

    const issues = checkData(catalog, "bus-stops", stops(), {});

    expect(entry.owner).toBe("src/bus/stops");
    expect(entry.schema).toBe(busStopsDataset);
    expect(issues).toEqual([]);
  });

  it("references each stop's subway station and each sequence's service, and lists its stop ids for others to reference", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["bus-stops"];
    const parsed = entry.schema.parse(stops());

    const references = entry.referencesOf(parsed);
    const ids = entry.idsOf(parsed);

    expect(references.filter((ref: { dataset: string }) => ref.dataset === "subwayStations")).toContainEqual({ dataset: "subwayStations", id: "jeongja", path: ["stops", 0, "subwayStationId"] });
    expect(references.filter((ref: { dataset: string }) => ref.dataset === "busServices").map((ref: { id: string }) => ref.id)).toEqual(Object.keys(stops().sequences));
    expect(new Set(references.map((ref: { dataset: string }) => ref.dataset))).toEqual(new Set(["subwayStations", "busServices"]));
    expect(ids).toEqual(stops().stops.map((stop: { id: string }) => stop.id));
    expect(ids).toContain("hssc-main-gate-in");
  });

  it("references an overlay entry's subway station", () => {
    const catalog = loadCatalog(srcLoader);
    const entry = catalog.datasets["bus-stops"];
    const parsed = entry.schema.parse({ ...stops(), topis: { "01592": { subwayStationId: "hyehwa" } } });

    expect(entry.referencesOf(parsed)).toContainEqual({ dataset: "subwayStations", id: "hyehwa", path: ["topis", "01592", "subwayStationId"] });
  });

  it("Unknown station stops the boot: refuses jeongja-exit2 naming the station jeongja2, once at its path", () => {
    const catalog = loadCatalog(srcLoader);
    const data = stops();
    const index = data.stops.findIndex((stop: { id: string }) => stop.id === "jeongja-exit2");
    data.stops[index].subwayStationId = "jeongja2";

    const lines = issueLines(checkData(catalog, "bus-stops", data, {}));

    expect(lines).toEqual([`bus-stops: stops.${index}.subwayStationId: stop jeongja-exit2: subwayStationId "jeongja2" is not a served subway station`]);
  });

  it("Strategy for an unknown sequence: refuses data without campus-inja regular, naming the sequence LANE_STRATEGIES sets busLane for, once", () => {
    const catalog = loadCatalog(srcLoader);
    const data = stops();
    delete data.sequences["campus-inja"].regular;

    const lines = issueLines(checkData(catalog, "bus-stops", data, {}));

    expect(lines).toEqual(["bus-stops: sequences.campus-inja.regular: sequences campus-inja.regular: opted in to estimates but has no stop sequence"]);
  });

  it("Ten positions: refuses an HSSC line of ten, naming the line and the count", () => {
    const catalog = loadCatalog(srcLoader);
    const data = stops();
    data.hssc.stations.pop();

    const lines = issueLines(checkData(catalog, "bus-stops", data, {}));

    expect(lines).toEqual(["bus-stops: hssc.stations: must list exactly 11 positions, the count the HSSC realtime view fills"]);
  });

  it("Unknown service: refuses sequences of campus-jaja, naming its path", () => {
    const catalog = loadCatalog(srcLoader);
    const data = stops();
    data.sequences["campus-jaja"] = data.sequences["campus-jain"];

    const lines = issueLines(checkData(catalog, "bus-stops", data, {}));

    expect(lines).toEqual(["bus-stops: sequences.campus-jaja: sequences campus-jaja: unknown service"]);
  });
});

describe("loadCatalog bus-stops against the target's stored timetables", () => {
  const stops = () => datasetFixture("../bus/fixtures/bus-stops.dataset.json") as Record<string, any>;
  const timetable = (file: string): Array<Record<string, any>> =>
    buildDocuments(parseTimetableFile(structuredClone(require(path.join(__dirname, "../../../scripts/data", file)))));
  const storedTimetables = () => ({ busSchedules: [...timetable("campus-schedule.json"), ...timetable("commute-schedule.json")] });

  it("declares bus_campus.bus_schedules, and only journey-routes declares a collection beside it", () => {
    const catalog = loadCatalog(srcLoader);

    const declaring = Object.entries(catalog.datasets).filter(([, entry]) => (entry as { collections?: string[] }).collections);

    expect(declaring.map(([name, entry]) => [name, (entry as { collections: string[] }).collections])).toEqual([
      ["bus-stops", ["busSchedules", "jongroRoutes", "jongroRoutePaths"]],
      ["journey-routes", ["buildings", "jongroRoutes", "jongroRoutePaths"]],
    ]);
    expect(catalog.collections.busSchedules).toMatchObject({ database: "MONGO_DB_NAME_BUS_CAMPUS", name: "bus_schedules" });
  });

  it("accepts revision 1 against both committed timetables, as npm run schedule stores them", () => {
    const checked = checkContent(loadCatalog(srcLoader), "bus-stops", stops(), {}, storedTimetables());

    expect(checked).toEqual({ issues: [], warnings: [] });
  });

  it("Stop added to a sequence: refuses a fourth 강남·양재 하교 stop while the stored entries list three times, naming the service, the route type and the entry times", () => {
    const data = stops();
    data.sequences["commute-gangnam-yangjae"].down.push({ stopId: "jamsil-exit5", action: "alight", timing: "estimated" });

    const lines = issueLines(checkData(loadCatalog(srcLoader), "bus-stops", data, {}, storedTimetables()));

    const short = (time: string) => `commute-gangnam-yangjae down ${time} (pilot): 3 stop times for a sequence of 4 stops`;
    expect(lines).toEqual([`bus-stops: sequences.commute-gangnam-yangjae.down: 4 timetable entries do not fit this sequence: ${short("17:00")}; ${short("18:00")}; ${short("19:15")}; and 1 more`]);
  });

  it("refuses a stored entry with no time at a stop the sequence schedules", () => {
    const timetables = storedTimetables();
    const gangnam = timetables.busSchedules.find((doc) => doc.serviceId === "commute-gangnam-yangjae")!;
    gangnam.entries[0].stopTimes[1] = null;

    const lines = issueLines(checkData(loadCatalog(srcLoader), "bus-stops", stops(), {}, timetables));

    expect(lines).toEqual([
      "bus-stops: sequences.commute-gangnam-yangjae.up: 1 timetable entry does not fit this sequence: commute-gangnam-yangjae up 07:40 (pilot): no time at stop 1, which the sequence schedules",
    ]);
  });

  it("warns, refusing nothing, when the timetables were not read", () => {
    const checked = checkContent(loadCatalog(srcLoader), "bus-stops", stops(), {});

    expect(checked.issues).toEqual([]);
    expect(issueLines(checked.warnings)).toEqual(["bus-stops: : bus_schedules was not read, so the sequences were not checked against the timetables"]);
  });

  it("reads a timetable file for --against as the documents npm run schedule writes from it, keyed by service and pattern", () => {
    const { busSchedules } = loadCatalog(srcLoader).collections;
    const raw = structuredClone(require("../../../scripts/data/commute-schedule.json"));

    const docs = busSchedules.fromFile(raw);

    expect(docs).toEqual(timetable("commute-schedule.json"));
    expect(docs.map(busSchedules.keyOf)).toContain("commute-gangnam-yangjae/pilot");
    expect(busSchedules.applyCommand("scripts/data/commute-schedule.json", true)).toBe("npm run schedule -- --file scripts/data/commute-schedule.json --prod");
    expect(busSchedules.applyCommand("next.json", false)).toBe("npm run schedule -- --file next.json");
  });

  it("names --create in the apply command for a file with a pattern the target lacks, and quotes a path with a space", () => {
    const { busSchedules } = loadCatalog(srcLoader).collections;

    expect(busSchedules.applyCommand("next.json", true, { create: true })).toBe("npm run schedule -- --file next.json --create --prod");
    expect(busSchedules.applyCommand("my timetables/next.json", false)).toBe("npm run schedule -- --file 'my timetables/next.json'");
  });
});

describe("loadCatalog bus-stops stop areas against the target's stored TOPIS registry and route lines", () => {
  const stops = () => datasetFixture("../bus/fixtures/bus-stops.dataset.json") as Record<string, any>;
  const withAreas = (...stopAreas: Array<{ id: string; stopIds: string[] }>): Record<string, any> => ({ ...stops(), stopAreas: stopAreas.map((area) => ({ name: { ko: "정류장" }, ...area })) });
  const storedTopis = () => ({ jongroRoutes: [...storedJongroRouteDocuments(), registryDoc7800()], jongroRoutePaths: storedJongroRoutePathDocuments() });
  const linesOf = (data: unknown, collections: Record<string, unknown> = storedTopis()) => issueLines(checkData(loadCatalog(srcLoader), "bus-stops", data, {}, collections));

  it("declares bus_campus.jongro_routes and jongro_route_paths, read for their stations", () => {
    const { jongroRoutes, jongroRoutePaths } = loadCatalog(srcLoader).collections;

    expect(jongroRoutes).toMatchObject({ database: "MONGO_DB_NAME_BUS_CAMPUS", name: "jongro_routes" });
    expect(jongroRoutePaths).toMatchObject({ database: "MONGO_DB_NAME_BUS_CAMPUS", name: "jongro_route_paths" });
    expect([jongroRoutes.keyOf({ _id: "jongro07" }), jongroRoutePaths.keyOf({ _id: "jongro07" })]).toEqual(["jongro07", "jongro07"]);
  });

  it("accepts an area of a catalog stop and the pole beside it, placing the pole at its stored route line's coordinates", () => {
    const data = withAreas({ id: "hyehwa-exit1", stopIds: ["hssc-hyehwa-exit1", "seoul-01592"] }, { id: "hssc-600th-area", stopIds: ["hssc-600th", "seoul-01618"] });

    expect(linesOf(data)).toEqual([]);
  });

  it("resolves a member named by a pole's station id, and refuses one no stored listed route serves", () => {
    const only7800 = registryDoc7800().stations.find((station) => /^\d{5}$/.test(station.arsId) && Number(station.arsId) !== 0 && !station.stationName.includes("미정차"))!;
    const accepted = withAreas({ id: "hyehwa-exit1", stopIds: ["hssc-hyehwa-exit1", "100900075"] });
    const repeated = withAreas({ id: "hyehwa-exit1", stopIds: ["hssc-hyehwa-exit1", "100900075", "seoul-01592"] });
    const refused = withAreas({ id: "far", stopIds: ["hssc-600th", "100999999", only7800.topisId] });

    expect(linesOf(accepted)).toEqual([]);
    expect(linesOf(repeated)).toEqual(['bus-stops: stopAreas.0.stopIds.2: "seoul-01592" is the stop 100900075, which this area lists already']);
    expect(linesOf(refused)).toEqual([
      'bus-stops: stopAreas.0.stopIds.1: "100999999" is neither a stop of this dataset nor a pole a listed TOPIS route serves',
      `bus-stops: stopAreas.0.stopIds.2: "${only7800.topisId}" is neither a stop of this dataset nor a pole a listed TOPIS route serves`,
    ]);
  });

  it("refuses a pole no stored listed route serves: an unknown one, and one only the unlisted 7800 serves", () => {
    const only7800 = registryDoc7800().stations.find((station) => /^\d{5}$/.test(station.arsId) && Number(station.arsId) !== 0 && !station.stationName.includes("미정차"))!;
    const data = withAreas({ id: "far", stopIds: ["hssc-600th", "seoul-99999", `seoul-${only7800.arsId}`] });

    expect(linesOf(data)).toEqual([
      'bus-stops: stopAreas.0.stopIds.1: "seoul-99999" is neither a stop of this dataset nor a pole a listed TOPIS route serves',
      `bus-stops: stopAreas.0.stopIds.2: "seoul-${only7800.arsId}" is neither a stop of this dataset nor a pole a listed TOPIS route serves`,
    ]);
  });

  it("resolves a pole a local stop's TOPIS alias claims to that stop, so listing both repeats it", () => {
    const data = withAreas({ id: "hssc-lot", stopIds: ["hssc-bus-lot", "seoul-01618"] });
    data.stops.find((stop: { id: string }) => stop.id === "hssc-bus-lot").topisIds = ["100900221"];

    expect(linesOf(data)).toEqual(['bus-stops: stopAreas.0.stopIds.1: "seoul-01618" is the stop hssc-bus-lot, which this area lists already']);
  });

  it("refuses the members of an area whose pole stands a stop further on, naming each one's distance from the centroid", () => {
    const data = withAreas({ id: "hssc-lot", stopIds: ["hssc-bus-lot", "seoul-01881"] });

    const lines = linesOf(data);

    expect(lines).toEqual([
      expect.stringMatching(/^bus-stops: stopAreas\.0\.stopIds\.0: stop hssc-bus-lot is \d+ m from the area's centroid, farther than 150 m$/),
      expect.stringMatching(/^bus-stops: stopAreas\.0\.stopIds\.1: stop 100900204 is \d+ m from the area's centroid, farther than 150 m$/),
    ]);
  });

  it("passes the areas with a warning when the registry or the route lines were not read, and says nothing for a revision with none", () => {
    const data = withAreas({ id: "far", stopIds: ["hssc-600th", "seoul-99999"] });

    const unread = checkContent(loadCatalog(srcLoader), "bus-stops", data, {}, { jongroRoutes: storedJongroRouteDocuments() });
    const without = checkContent(loadCatalog(srcLoader), "bus-stops", stops(), {}, { jongroRoutes: storedJongroRouteDocuments() });

    expect(unread.issues).toEqual([]);
    expect(issueLines(unread.warnings)).toContain("bus-stops: stopAreas: jongro_routes or jongro_route_paths was not read, so the stop areas' members were not checked");
    expect(issueLines(without.warnings).filter((line) => line.includes("stopAreas"))).toEqual([]);
  });

  it("lists its stop area ids beside its stop ids for others to reference", () => {
    const entry = loadCatalog(srcLoader).datasets["bus-stops"];
    const parsed = entry.schema.parse(withAreas({ id: "hyehwa-exit1", stopIds: ["hssc-hyehwa-exit1", "seoul-01592"] }));

    const ids = entry.idsOf(parsed);

    expect(ids).toEqual([...stops().stops.map((stop: { id: string }) => stop.id), "hyehwa-exit1"]);
  });
});
