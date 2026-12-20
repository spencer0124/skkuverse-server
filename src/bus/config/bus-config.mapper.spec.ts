/**
 * docs/decisions/0013-runtime-data-in-mongodb.md
 * docs/decisions/0019-bus-live-api.md
 */
import { storedBusRegistryService } from "../../../__tests__/helpers/bus/bus-registry";
import { busStopsFixture } from "../../../__tests__/helpers/bus/bus-stops";
import { routeAttributesFixture } from "../../../__tests__/helpers/bus/route-attributes";
import arrivals7800 from "../../../__tests__/nest/bus/fixtures/topis-7800-arrivals.json";
import { JONGRO_ROUTES } from "../bus.constants";
import { SERVICE_CONFIG } from "../bus.constants";
import { toPoleStopId } from "../bus.rules";
import type { JongroRouteAttributes } from "../bus.types";
import type { BusStopsData } from "../stops/bus-stops.document";
import type { AnyStation, AttributedJongroRoute } from "./bus-config.types";
import { HSSC_STOP_IDS } from "../../../__tests__/helpers/bus/station-stop-ids";
import { WEBVIEW_ORIGIN } from "../../shared/webview-origin.constants";
import { capturedRoutePathOf } from "../../../__tests__/helpers/bus/bus-route-path";
import { mapStations, toBusGroupIds, toBusGroups } from "./bus-config.mapper";
import { toHsscDirections, toJongroDirections } from "./bus-config.rules";

const NO_STOPS = { sequences: {}, stops: [] };
const ROUTE_IDS = ["jongro02", "jongro07", "jongro08"];
const NO_ALIASES = { stopIdByArsId: new Map<string, string>(), stopIdByTopisId: new Map<string, string>() };
const HSSC_DIRECTION_IDS = toHsscDirections("ko").directionIds;

const HSSC_LINE = (busStopsFixture() as unknown as BusStopsData).hssc.stations;

let jongroRoutes: AttributedJongroRoute[] = [];

beforeAll(async () => {
  const { routes } = routeAttributesFixture();
  jongroRoutes = (await storedBusRegistryService().listRoutes()).map((route) => ({
    route,
    attributes: routes[route.id]!,
    directions: toJongroDirections(route.registryStations, capturedRoutePathOf(route.id).stations, "ko"),
  }));
});

const jongroGroupOf = (routes: AttributedJongroRoute[], id: string) =>
  toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes: routes, webviewOrigin: WEBVIEW_ORIGIN }).find((g) => g.id === id)!;

type JongroScreen = { refreshInterval: number; stations: Array<{ name: string; stationNumber: string | null; transferLines: Array<{ line: string; color: string }> }> };

type ScheduleService = { serviceId: string; refresh?: unknown };

function scheduleServicesById(): Map<string, ScheduleService> {
  const groups = toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes, webviewOrigin: WEBVIEW_ORIGIN });
  const services = groups.flatMap((g) => ("services" in g.screen ? (g.screen.services as ScheduleService[]) : []));
  return new Map(services.map((s) => [s.serviceId, s]));
}

describe("mapStations", () => {
  it("lists the stored HSSC line's 혜화역 1번출구 position with its subway line, no stop number and its stop id last", () => {
    // Act
    const mapped = mapStations(HSSC_LINE, HSSC_DIRECTION_IDS);

    // Assert
    expect(mapped).toHaveLength(11);
    expect(mapped[6]).toEqual({
      index: 6,
      name: "혜화역 1번출구",
      subtitle: "Hyehwa Station (Shuttle Bus Stop)",
      stationNumber: null,
      directionId: "toCampus",
      isFirstStation: false,
      isLastStation: false,
      isRotationStation: false,
      isPassThrough: false,
      isAlightOnly: false,
      transferLines: [{ line: "4", color: "00A5DE" }],
      stopId: "hssc-hyehwa-exit1",
    });
  });

  it("lists an HSSC station with its English subtitle", () => {
    // Act
    const [first] = mapStations(HSSC_LINE, HSSC_DIRECTION_IDS);

    // Assert
    expect(first).toEqual({
      index: 0,
      name: "농구장",
      subtitle: "Basketball Court (Shuttle Bus Stop)",
      stationNumber: null,
      directionId: "fromCampus",
      isFirstStation: true,
      isLastStation: false,
      isRotationStation: false,
      isPassThrough: false,
      isAlightOnly: false,
      transferLines: [],
      stopId: "hssc-basketball-court",
    });
  });

  it("leaves a station without its own subtitle at null and keeps its stop number apart", () => {
    // Arrange
    const station = { ...jongroRoutes[0]!.route.stations[0]!, stationNumber: "01881", transferLines: [] };

    // Act
    const [mapped] = mapStations([station], [null]);

    // Assert
    expect(mapped).toMatchObject({ subtitle: null, stationNumber: "01881" });
    expect(mapStations([{ ...station, stationNumber: null }], [null])[0]).toMatchObject({ subtitle: null, stationNumber: null });
  });
  it("gives each HSSC position its stored stop id as its last field, and the two non-stop positions no key", () => {
    // Act
    const mapped = mapStations(HSSC_LINE, HSSC_DIRECTION_IDS);

    // Assert
    expect(mapped.map((station) => station.stopId ?? null)).toEqual(HSSC_STOP_IDS);
    for (const index of [5, 7]) expect(mapped[index]).not.toHaveProperty("stopId");
    for (const station of mapped.filter((candidate) => "stopId" in candidate)) expect(Object.keys(station).at(-1)).toBe("stopId");
  });
});

describe("toBusGroupIds", () => {
  it("lists the fixed groups, then every configured Jongro route, without their stations", () => {
    // Act & Assert
    expect(toBusGroupIds(JONGRO_ROUTES)).toEqual(["hssc", "campus", "fasttrack", "commute", "jongro02", "jongro07", "jongro08"]);
  });
});

describe("toBusGroups", () => {
  it("orders hssc, campus, fasttrack, commute, then the Jongro routes", () => {
    // Act
    const groups = toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes, webviewOrigin: WEBVIEW_ORIGIN });

    // Assert
    expect(groups.map((g) => g.id)).toEqual(["hssc", "campus", "fasttrack", "commute", "jongro02", "jongro07", "jongro08"]);
  });

  it("leaves out `stops` when a schedule group references none", () => {
    // Act
    const groups = toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes, webviewOrigin: WEBVIEW_ORIGIN });

    // Assert
    expect(groups[1]!.screen).not.toHaveProperty("stops");
  });
});

describe("toBusGroups refresh", () => {
  it("offers a traffic refresh every 60 s on each campus and commute service", () => {
    // Act
    const services = scheduleServicesById();

    // Assert
    const withRefresh = [...services.values()].filter((s) => s.refresh).map((s) => s.serviceId);
    expect(withRefresh).toEqual([
      "campus-inja",
      "campus-jain",
      "commute-jeongja",
      "commute-jamsil",
      "commute-dogok",
      "commute-gangnam-yangjae",
      "commute-gwanggyo",
    ]);
    for (const serviceId of withRefresh) expect(services.get(serviceId)!.refresh).toEqual({ targets: ["traffic"], intervalSec: 60 });
  });

  it("leaves out `refresh` on the fasttrack service, which serves no estimates", () => {
    // Act
    const fasttrack = scheduleServicesById().get("fasttrack-inja")!;

    // Assert
    expect(fasttrack).not.toHaveProperty("refresh");
  });

  it("leaves out `refresh` once a service stops opting in to estimates", () => {
    // Arrange
    const entry = SERVICE_CONFIG["campus-jain"]!;
    const eta = entry.eta;
    delete entry.eta;

    try {
      // Act
      const services = scheduleServicesById();

      // Assert
      expect(services.get("campus-jain")).not.toHaveProperty("refresh");
      expect(services.get("campus-inja")).toHaveProperty("refresh");
    } finally {
      entry.eta = eta;
    }
  });
});

describe("toBusGroups for a Jongro route", () => {
  it("appends the route's stations version to its realtime screen, before the live route's fields", () => {
    // Act
    const groups = toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes, webviewOrigin: WEBVIEW_ORIGIN });

    // Assert
    const screen = groups.find((g) => g.id === "jongro07")!.screen as Record<string, unknown>;
    expect(screen.stationsVersion).toBe(jongroRoutes[1]!.route.stationsVersion);
    expect(Object.keys(screen).slice(-4)).toEqual(["stationsVersion", "liveEndpoint", "isLoop", "capabilities"]);
    expect(groups.find((g) => g.id === "hssc")!.screen).not.toHaveProperty("stationsVersion");
  });

  it("takes the card's theme color and icon type and the screen's refresh interval from the route's attributes", () => {
    // Arrange
    const attributes: JongroRouteAttributes = { ...jongroRoutes[1]!.attributes, themeColor: "1E88E5", iconType: "town", refreshInterval: 30 };

    // Act
    const group = jongroGroupOf([{ ...jongroRoutes[1]!, attributes }], "jongro07");

    // Assert
    expect(group.card).toMatchObject({ themeColor: "1E88E5", iconType: "town" });
    expect((group.screen as unknown as JongroScreen).refreshInterval).toBe(30);
  });

  it("gives a station the transfer lines of its ARS number, wherever it sits, and none to a station without an entry", () => {
    // Arrange
    const { route } = jongroRoutes[1]!;
    const moved = { ...route, stations: [route.stations[1]!, { ...route.stations[0]!, stationNumber: "01589" }] };
    const attributes: JongroRouteAttributes = { ...jongroRoutes[1]!.attributes, transferLinesByArsId: { "01589": [{ line: "1", color: "0052A4" }] } };

    // Act
    const group = jongroGroupOf([{ ...jongroRoutes[1]!, route: moved, attributes }], "jongro07");

    // Assert
    expect((group.screen as unknown as JongroScreen).stations.map((s) => s.transferLines)).toEqual([[], [{ line: "1", color: "0052A4" }]]);
  });

  it("gives no transfer lines to a station whose ARS number names an Object.prototype member", () => {
    // Arrange
    const { route, attributes } = jongroRoutes[1]!;
    const odd = { ...route, stations: [{ ...route.stations[0]!, stationNumber: "constructor" }] };

    // Act
    const group = jongroGroupOf([{ ...jongroRoutes[1]!, route: odd, attributes }], "jongro07");

    // Assert
    expect((group.screen as unknown as JongroScreen).stations[0]!.transferLines).toEqual([]);
  });

  it("carries the transfer badges of the 2026-09 review on the stations they belong to", () => {
    // Arrange
    const screenOf = (id: string) => jongroGroupOf(jongroRoutes, id).screen as unknown as JongroScreen;
    const linesOf = (id: string, name: string, nth = 0) => screenOf(id).stations.filter((s) => s.name === name)[nth]!.transferLines.map((t) => t.line);

    // Act
    const r02 = screenOf("jongro02");
    const r08 = screenOf("jongro08");

    // Assert
    expect(r02.stations[11]!.transferLines).toEqual([
      { line: "1", color: "0052A4" },
      { line: "3", color: "EF7C1C" },
      { line: "5", color: "996CAC" },
    ]);
    expect(linesOf("jongro02", "조계사")).toEqual(["1"]);
    expect(linesOf("jongro02", "가회동주민센터", 1)).toEqual(["3"]);
    expect(linesOf("jongro08", "효제초교.연동교회.김마리아활동터")).toEqual(["1"]);
    expect(linesOf("jongro07", "성대입구")).toEqual(["4"]);
    expect(r08.stations[16]!.name).toBe("종로5가역.광장시장");
    expect(r08.stations[16]!.transferLines).toEqual([{ line: "1", color: "0052A4" }]);
    expect(r08.stations[9]!.transferLines).toEqual([{ line: "4", color: "00A5DE" }]);
  });
});

describe("toBusGroups stop ids on a Jongro route's stations", () => {
  type Station = { stationNumber: string | null; transferLines: unknown[]; stopId?: string };
  const stationsOf = (routes: AttributedJongroRoute[], id: string, stopIdByArsId: ReadonlyMap<string, string> = NO_ALIASES.stopIdByArsId) =>
    (toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: { ...NO_ALIASES, stopIdByArsId }, jongroRoutes: routes, webviewOrigin: WEBVIEW_ORIGIN })
      .find((g) => g.id === id)!.screen as unknown as { stations: Station[] }).stations;

  it("Jongno station: gives 종로07's station 01592 the stop id 100900075 after its transfer lines", () => {
    // Act
    const station = stationsOf(jongroRoutes, "jongro07").find((candidate) => candidate.stationNumber === "01592")!;

    // Assert
    expect(station.stopId).toBe("100900075");
    expect(Object.keys(station).slice(-2)).toEqual(["transferLines", "stopId"]);
  });

  it("gives every stored station of each route its station id, the terminal 종로02 lists twice at both its indexes", () => {
    // Act
    const byRoute = ROUTE_IDS.map((id) => stationsOf(jongroRoutes, id));

    // Assert
    byRoute.forEach((stations, routeIndex) => expect(stations.map((s) => s.stopId)).toEqual(jongroRoutes.find(({ route }) => route.id === ROUTE_IDS[routeIndex])!.route.stations.map((s) => s.topisId)));
    expect([byRoute[0]![0]!.stopId, byRoute[0]!.at(-1)!.stopId]).toEqual(["100900204", "100900204"]);
  });

  it("gives an aliased pole its local stop's id, and the other poles their own", () => {
    // Arrange
    const aliases = new Map([["01618", "hssc-bus-lot"]]);

    // Act
    const stations = stationsOf(jongroRoutes, "jongro07", aliases);

    // Assert
    expect(stations.find((s) => s.stationNumber === "01618")!.stopId).toBe("hssc-bus-lot");
    expect(stations.find((s) => s.stationNumber === "01616")!.stopId).toBe("100900219");
  });

  it.each(["0", ""])("gives a virtual stop (ARS number %j) no stopId key", (arsId) => {
    // Arrange
    const { route, attributes } = jongroRoutes[1]!;
    const virtual = { ...route, stations: [{ ...route.stations[0]!, stationNumber: arsId }, route.stations[1]!] };

    // Act
    const stations = stationsOf([{ ...jongroRoutes[1]!, route: virtual, attributes }], "jongro07");

    // Assert
    expect(stations[0]).not.toHaveProperty("stopId");
    expect(stations[1]!.stopId).toBe(route.stations[1]!.topisId);
  });
});

describe("toBusGroups pass-through stations, which the app cannot tell from a missing stopId alone", () => {
  type Station = Record<string, unknown> & { isPassThrough?: unknown; stationNumber: string | null };
  const stationsOf = (routes: AttributedJongroRoute[], id: string) =>
    (toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes: routes, webviewOrigin: WEBVIEW_ORIGIN })
      .find((g) => g.id === id)!.screen as unknown as { stations: Station[] }).stations;

  it("marks the two non-stop 혜화동로터리 HSSC positions (indexes 5 and 7) as pass-through, and every other HSSC position not", () => {
    // Act
    const stations = stationsOf(jongroRoutes, "hssc");

    // Assert
    expect(stations.map((station) => station.isPassThrough)).toEqual([false, false, false, false, false, true, false, true, false, false, false]);
  });

  it("marks no Jongno station as pass-through, a virtual stop without a stop id included", () => {
    // Arrange
    const { route, attributes } = jongroRoutes[1]!;
    const virtual = { ...route, stations: [{ ...route.stations[0]!, stationNumber: "0" }, ...route.stations.slice(1)] };

    // Act
    const byRoute = [...["jongro02", "jongro07", "jongro08"].map((id) => stationsOf(jongroRoutes, id)), stationsOf([{ ...jongroRoutes[1]!, route: virtual, attributes }], "jongro07")];

    // Assert
    expect(byRoute.at(-1)![0]).not.toHaveProperty("stopId");
    for (const stations of byRoute) expect(stations.map((station) => station.isPassThrough)).toEqual(stations.map(() => false));
  });

  it("serves isPassThrough after isRotationStation, so stopId stays each station's last field", () => {
    // Act
    const [rotary, stop] = [stationsOf(jongroRoutes, "hssc")[5]!, stationsOf(jongroRoutes, "jongro07")[0]!];

    // Assert
    expect(Object.keys(rotary).slice(-4)).toEqual(["isRotationStation", "isPassThrough", "isAlightOnly", "transferLines"]);
    expect(Object.keys(stop).slice(-5)).toEqual(["isRotationStation", "isPassThrough", "isAlightOnly", "transferLines", "stopId"]);
  });
});

describe("toBusGroups drop-off-only stations, which only a name marker used to say", () => {
  type Station = Record<string, unknown> & { isAlightOnly?: unknown };
  const stationsOf = (hsscStations: BusStopsData["hssc"]["stations"], id: string, routes = jongroRoutes) =>
    (toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations, aliases: NO_ALIASES, jongroRoutes: routes, webviewOrigin: WEBVIEW_ORIGIN })
      .find((g) => g.id === id)!.screen as unknown as { stations: Station[] }).stations;
  const flaggedLine = (flags: Record<number, boolean>) => HSSC_LINE.map((station, index) => (index in flags ? { ...station, isAlightOnly: flags[index]! } : station));

  it("serves every HSSC position false when the stored line leaves the flag out, as revisions 1 and 2 do", () => {
    // Act
    const stations = stationsOf(HSSC_LINE, "hssc");

    // Assert
    expect(stations.map((station) => station.isAlightOnly)).toEqual(HSSC_LINE.map(() => false));
  });

  it("serves the stored flag: 올림픽기념국민생활관 and 혜화동우체국 (indexes 3 and 4) true, a stored false false", () => {
    // Act
    const stations = stationsOf(flaggedLine({ 3: true, 4: true, 6: false }), "hssc");

    // Assert
    expect(stations.map((station) => station.isAlightOnly)).toEqual([false, false, false, true, true, false, false, false, false, false, false]);
  });

  it("serves every Jongno station false", () => {
    // Act
    const byRoute = ["jongro02", "jongro07", "jongro08"].map((id) => stationsOf(flaggedLine({ 3: true }), id));

    // Assert
    for (const stations of byRoute) expect(stations.map((station) => station.isAlightOnly)).toEqual(stations.map(() => false));
  });

  it("serves isAlightOnly right after isPassThrough, so stopId stays each station's last field", () => {
    // Act
    const [olympicHall, stop] = [stationsOf(flaggedLine({ 3: true }), "hssc")[3]!, stationsOf(HSSC_LINE, "jongro07")[0]!];

    // Assert
    expect(Object.keys(olympicHall).slice(-4)).toEqual(["isPassThrough", "isAlightOnly", "transferLines", "stopId"]);
    expect(Object.keys(stop).slice(-4)).toEqual(["isPassThrough", "isAlightOnly", "transferLines", "stopId"]);
  });
});

describe("toBusGroups directions", () => {
  type Station = Record<string, unknown> & { directionId?: unknown };
  type Screen = Record<string, unknown> & { stations: Station[]; directions?: unknown };
  const screenOf = (id: string, lang: "ko" | "en" | "zh" = "ko", routes = jongroRoutes) =>
    toBusGroups({ lang, stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes: routes, webviewOrigin: WEBVIEW_ORIGIN }).find((g) => g.id === id)!
      .screen as unknown as Screen;

  it("serves the HSSC line's 하교 (positions 0 to 5) and 등교 (6 to 10), each station on its own", () => {
    // Act
    const screen = screenOf("hssc");

    // Assert
    expect(screen.directions).toEqual([
      { id: "fromCampus", label: "하교", fromIndex: 0, toIndex: 5 },
      { id: "toCampus", label: "등교", fromIndex: 6, toIndex: 10 },
    ]);
    expect(screen.stations.map((station) => station.directionId)).toEqual([...Array(6).fill("fromCampus"), ...Array(5).fill("toCampus")]);
  });

  it("labels the HSSC directions in the request language", () => {
    // Act
    const [en, zh] = [screenOf("hssc", "en"), screenOf("hssc", "zh")];

    // Assert
    expect(en.directions).toEqual([expect.objectContaining({ id: "fromCampus", label: "From campus" }), expect.objectContaining({ id: "toCampus", label: "To campus" })]);
    expect(zh.directions).toEqual([expect.objectContaining({ label: "放学" }), expect.objectContaining({ label: "上学" })]);
  });

  it("serves a Jongno route's joined directions, 종로07 split after its turnaround", () => {
    // Act
    const screen = screenOf("jongro07");

    // Assert
    expect(screen.directions).toEqual([
      { id: "100900043", label: "이화사거리 방면", fromIndex: 0, toIndex: 12 },
      { id: "100900220", label: "성균관대운동장 방면", fromIndex: 13, toIndex: 21 },
    ]);
    expect(screen.stations.map((station) => station.directionId)).toEqual([...Array(13).fill("100900043"), ...Array(9).fill("100900220")]);
  });

  it("serves none and every station null for a route whose directions did not join", () => {
    // Arrange
    const unjoined = jongroRoutes.map((jongroRoute) => ({ ...jongroRoute, directions: toJongroDirections(jongroRoute.route.registryStations, undefined, "ko") }));

    // Act
    const screen = screenOf("jongro07", "ko", unjoined);

    // Assert
    expect(screen.directions).toEqual([]);
    expect(screen.stations.map((station) => station.directionId)).toEqual(Array(22).fill(null));
  });

  it("puts directions right after stations and directionId right after stationNumber, every other field in place", () => {
    // Act
    const [hssc, jongro] = [screenOf("hssc"), screenOf("jongro07")];

    // Assert
    expect(Object.keys(hssc).slice(0, 6)).toEqual(["dataEndpoint", "refreshInterval", "lastStationIndex", "stations", "directions", "features"]);
    expect(Object.keys(jongro).slice(0, 6)).toEqual(["dataEndpoint", "refreshInterval", "lastStationIndex", "stations", "directions", "features"]);
    expect(Object.keys(jongro.stations[0]!).slice(0, 6)).toEqual(["index", "name", "subtitle", "stationNumber", "directionId", "isFirstStation"]);
    expect(Object.keys(hssc.stations[5]!).slice(0, 6)).toEqual(["index", "name", "subtitle", "stationNumber", "directionId", "isFirstStation"]);
  });

  it("leaves the schedule groups without directions", () => {
    // Act & Assert
    for (const id of ["campus", "fasttrack", "commute"]) expect(screenOf(id)).not.toHaveProperty("directions");
  });
});

describe("toBusGroups per-route facts", () => {
  const groupsOf = (routes: AttributedJongroRoute[]) =>
    toBusGroups({ lang: "ko", stops: { campus: NO_STOPS, commute: NO_STOPS }, hsscStations: HSSC_LINE, aliases: NO_ALIASES, jongroRoutes: routes, webviewOrigin: WEBVIEW_ORIGIN });
  const restated = (id: string, facts: Partial<AttributedJongroRoute["route"]>) =>
    jongroRoutes.map((jongroRoute) => (jongroRoute.route.id === id ? { ...jongroRoute, route: { ...jongroRoute.route, ...facts } } : jongroRoute));

  it("serves a Jongro group the capabilities its route states", () => {
    // Arrange
    const capabilities = { positionSource: "gps", occupancy: false, plateNumber: true, lastBus: true, lowFloor: true } as const;

    // Act
    const groups = groupsOf(restated("jongro07", { capabilities }));

    // Assert
    expect(groups.find((group) => group.id === "jongro07")?.screen).toMatchObject({ isLoop: false, capabilities });
    expect(groups.find((group) => group.id === "jongro08")?.screen).toMatchObject({ capabilities: { occupancy: true } });
  });

  it("leaves out a route that is not listed, keeping the others in order", () => {
    // Act
    const groups = groupsOf(restated("jongro07", { isListed: false }));

    // Assert
    expect(groups.map((group) => group.id)).toEqual(["hssc", "campus", "fasttrack", "commute", "jongro02", "jongro08"]);
  });
});

describe("mapStations on a TOPIS route with virtual stations", () => {
  const rows = arrivals7800.msgBody.itemList;
  const stations7800: AnyStation[] = rows.map((row, index) => ({
    sequence: row.staOrd,
    stationName: row.stNm,
    stationNumber: row.arsId,
    topisId: row.stId,
    isFirstStation: index === 0,
    isLastStation: index === rows.length - 1,
    isRotationStation: row.stId === "121001315",
    transferLines: [],
    stopId: toPoleStopId({ arsId: row.arsId, topisId: row.stId }, NO_ALIASES.stopIdByArsId),
  }));

  it("serves 7800's 19 …(미정차) stations isPassThrough true and every other station false", () => {
    // Act
    const mapped = mapStations(stations7800, []);

    // Assert
    expect(mapped.filter((station) => station.isPassThrough).map((station) => station.index + 1)).toEqual([28, 29, 30, 32, 33, 34, 35, 36, 40, 42, 43, 45, 46, 47, 48, 49, 51, 52, 53]);
    expect(mapped.filter((station) => !station.isPassThrough)).toHaveLength(61);
  });

  it("serves every stored Jongro station isPassThrough false", () => {
    // Act
    const mapped = jongroRoutes.flatMap(({ route }) => mapStations(route.stations.map((station) => ({ ...station, transferLines: [] })), []));

    // Assert
    expect(mapped.filter((station) => station.isPassThrough)).toEqual([]);
    expect(mapped).toHaveLength(80);
  });
});

describe("toBusGroupIds per-route facts", () => {
  it("lists only the routes that are listed", () => {
    // Arrange
    const routes = JONGRO_ROUTES.map((route) => (route.id === "jongro08" ? { ...route, isListed: false } : route));

    // Act & Assert
    expect(toBusGroupIds(routes)).toEqual(["hssc", "campus", "fasttrack", "commute", "jongro02", "jongro07"]);
  });
});
