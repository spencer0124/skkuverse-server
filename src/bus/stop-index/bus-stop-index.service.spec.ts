/**
 * docs/decisions/0013-runtime-data-in-mongodb.md
 * docs/decisions/0019-bus-live-api.md
 * docs/decisions/0022-journey-and-call-spec.md
 */
jest.mock("../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
import { capturedRoutePathOf } from "../../../__tests__/helpers/bus/bus-route-path";
import { storedBusRegistryRepository, storedBusRegistryService } from "../../../__tests__/helpers/bus/bus-registry";
import { busStopsFixture, storedBusStopsRepository, storedBusStopsService } from "../../../__tests__/helpers/bus/bus-stops";
import { FakeBusRoutePathService } from "../../../__tests__/helpers/fakes/bus/bus-route-path.service.fake";
import { registryDoc7800 } from "../../../__tests__/helpers/bus/topis-7800";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import { logText } from "../../../__tests__/helpers/log-text";
import logger from "../../infra/logger";
import type { BusRoutePathService } from "../route-path/bus-route-path.service";
import { BusStopIndexService } from "./bus-stop-index.service";

const NOW = new Date("2026-10-21T13:52:00.000Z");
const PAST_REGISTRY_TTL_MS = 31_000;
type FixtureStop = { id: string; arsIds?: string[] };

function setup({ aliases = {} as Record<string, string[]> } = {}) {
  const data = busStopsFixture() as unknown as { stops: FixtureStop[] };
  for (const [stopId, arsIds] of Object.entries(aliases)) data.stops.find((stop) => stop.id === stopId)!.arsIds = arsIds;
  const stopsRepository = storedBusStopsRepository(data);
  const registryRepository = storedBusRegistryRepository();
  const routePaths = new FakeBusRoutePathService();
  routePaths.routePaths = {
    routePaths: [
      { routeId: "jongro02", code: "02", ...capturedRoutePathOf("jongro02") },
      { routeId: "jongro07", code: "07", ...capturedRoutePathOf("jongro07") },
      { routeId: "jongro08", code: "08", ...capturedRoutePathOf("jongro08") },
    ],
    hasMissingRoutes: false,
  };
  const service = new BusStopIndexService(
    storedBusStopsService(stopsRepository, { now: () => new Date() }),
    storedBusRegistryService(registryRepository),
    asReal<BusRoutePathService>(routePaths),
    { now: () => new Date() },
  );
  return { service, data, stopsRepository, registryRepository, routePaths };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("BusStopIndexService.findStop and the index it reads", () => {
  it("builds the index once while the revision and the stations versions stay", async () => {
    // Arrange
    const { service } = setup();

    // Act
    const first = await service.findStop("seoul-01592");
    const second = await service.findStop("seoul-01592");

    // Assert
    expect(second!.routes).toBe(first!.routes);
    expect(first!.routes.map((route) => route.groupId)).toEqual(["jongro07", "jongro08"]);
  });

  it("rebuilds the index once a route's stations version changes", async () => {
    // Arrange
    const { service, registryRepository } = setup();
    const before = await service.findStop("seoul-01999");
    const jongro08 = registryRepository.routes.get("jongro08")!;
    jongro08.stations = [...jongro08.stations, { topisId: "NEW", arsId: "01999", stationName: "새 정류장", sequence: jongro08.stations.length + 1 }];
    jongro08.stationsVersion = "added-01999";
    jest.setSystemTime(NOW.getTime() + PAST_REGISTRY_TTL_MS);

    // Act
    const after = await service.findStop("seoul-01999");

    // Assert
    expect(before).toBeNull();
    expect(after?.routes).toEqual([{ kind: "jongro", groupId: "jongro08", stationIndex: 31, towards: null, stationsVersion: "added-01999" }]);
  });

  it("warns of an alias no stored station has once per revision", async () => {
    // Arrange
    const { service, stopsRepository, data } = setup({ aliases: { "hssc-600th": ["09999"] } });

    // Act
    await service.findStop("hssc-600th");
    await service.findStop("hssc-600th");
    stopsRepository.storeStops(data);
    jest.setSystemTime(NOW.getTime() + 61_000);
    await service.findStop("hssc-600th");

    // Assert
    const warnings = jest.mocked(logger.warn).mock.calls.filter((call) => (call[0] as { event?: string }).event === "bus.stop_index.alias_unmatched");
    expect(warnings).toHaveLength(2);
    expect(logText(warnings[0])).toContain("09999");
    expect(warnings.map((call) => (call[0] as { revision: number }).revision)).toEqual([1, 2]);
  });

  it("leaves out a route whose registry is missing", async () => {
    // Arrange
    const { service, registryRepository } = setup();
    registryRepository.routes.delete("jongro07");

    // Act
    const stop = await service.findStop("seoul-01592");

    // Assert
    expect(stop?.routes.map((route) => route.groupId)).toEqual(["jongro08"]);
  });

  it("answers the stops' 503 when they were never read", async () => {
    // Arrange
    const { service, stopsRepository } = setup();
    stopsRepository.stored = null;

    // Act & Assert
    await expect(service.findStop("hssc-bus-lot")).rejects.toMatchObject({ code: "BUS_STOPS_UNAVAILABLE", httpStatus: 503 });
  });
});

describe("BusStopIndexService.findStop", () => {
  it("finds a TOPIS pole with its route line's coordinates", async () => {
    // Arrange
    const { service } = setup();

    // Act
    const stop = await service.findStop("seoul-01592");

    // Assert
    expect(stop).toMatchObject({ id: "100900075", localStop: null, coords: { lat: 37.5834729904, lng: 127.0017632862 } });
    expect(stop?.snapshot.revision).toBe(1);
  });

  it("finds a local stop with its own coordinates", async () => {
    // Arrange
    const { service } = setup();

    // Act
    const stop = await service.findStop("jeongja-exit3");

    // Assert
    expect(stop).toMatchObject({ id: "jeongja-exit3", localStop: { id: "jeongja-exit3" }, coords: { lat: 37.365499, lng: 127.107906 } });
  });

  it("finds an HSSC stop with no coordinates", async () => {
    // Arrange
    const { service, data, stopsRepository } = setup();
    const withoutCoords: Record<string, unknown> = data.stops.find((stop) => stop.id === "hssc-hyehwa-exit1")!;
    delete withoutCoords.coords;
    stopsRepository.storeStops(data);

    // Act
    const stop = await service.findStop("hssc-hyehwa-exit1");

    // Assert
    expect(stop).toMatchObject({ id: "hssc-hyehwa-exit1", coords: null });
  });

  it("resolves an aliased pole to its local stop", async () => {
    // Arrange
    const { service } = setup({ aliases: { "hssc-bus-lot": ["01618"] } });

    // Act
    const byPole = await service.findStop("seoul-01618");
    const bySlug = await service.findStop("hssc-bus-lot");

    // Assert
    expect(byPole?.id).toBe("hssc-bus-lot");
    expect(byPole?.routes.map((route) => route.groupId)).toEqual(["campus", "campus", "jongro07"]);
    expect(bySlug?.routes).toEqual(byPole?.routes);
  });

  it("draws an aliased local stop with no coordinates at its pole", async () => {
    // Arrange
    const { service, data, stopsRepository } = setup({ aliases: { "hssc-student-center": ["01618"] } });
    const withoutCoords: Record<string, unknown> = data.stops.find((stop) => stop.id === "hssc-student-center")!;
    delete withoutCoords.coords;
    stopsRepository.storeStops(data);

    // Act
    const stop = await service.findStop("hssc-student-center");

    // Assert
    expect(stop?.coords).toEqual({ lat: 37.5874203934, lng: 126.9936746328 });
  });

  it("finds a pole with no coordinates when the route lines cannot be read", async () => {
    // Arrange
    const { service, routePaths } = setup();
    routePaths.failWith = new Error("unreadable");

    // Act
    const stop = await service.findStop("seoul-01592");

    // Assert
    expect(stop).toMatchObject({ id: "100900075", coords: null });
  });

  it.each(["seoul-99999", "hssc-nowhere", "seoul-0159"])("answers null for %s, which no served route stops at", async (stopId) => {
    // Arrange
    const { service } = setup();

    // Act & Assert
    expect(await service.findStop(stopId)).toBeNull();
  });

  it("answers the missing route's 503 for a pole only it could name, and finds the others", async () => {
    // Arrange
    const { service, registryRepository } = setup();
    registryRepository.routes.delete("jongro07");

    // Act & Assert
    await expect(service.findStop("seoul-01616")).rejects.toMatchObject({ code: "JONGRO_REGISTRY_UNAVAILABLE", httpStatus: 503 });
    expect((await service.findStop("seoul-01592"))?.routes.map((route) => route.groupId)).toEqual(["jongro08"]);
    expect((await service.findStop("hssc-bus-lot"))?.id).toBe("hssc-bus-lot");
  });
});

describe("BusStopIndexService.findStop by national station id and by legacy id", () => {
  it("finds a pole by its station id, and by its legacy id as that same stop", async () => {
    // Arrange
    const { service } = setup();

    // Act
    const [byStationId, byLegacyId] = [await service.findStop("100900075"), await service.findStop("seoul-01592")];

    // Assert
    expect(byStationId).toMatchObject({ id: "100900075", localStop: null, coords: { lat: 37.5834729904, lng: 127.0017632862 } });
    expect(byLegacyId?.id).toBe("100900075");
    expect(byLegacyId?.routes).toEqual(byStationId?.routes);
  });

  it("resolves an aliased pole's station id to its local stop", async () => {
    // Arrange
    const { service } = setup({ aliases: { "hssc-bus-lot": ["01618"] } });

    // Act
    const stop = await service.findStop("100900221");

    // Assert
    expect(stop?.id).toBe("hssc-bus-lot");
  });

  it.each(["100999999", "seoul-99999"])("answers null for %s, which names no served pole", async (stopId) => {
    // Arrange
    const { service } = setup();

    // Act & Assert
    expect(await service.findStop(stopId)).toBeNull();
  });

  it.each(["100900219", "seoul-01616"])("answers the unread route's 503 for %s, a pole only it names", async (stopId) => {
    // Arrange
    const { service, registryRepository } = setup();
    registryRepository.routes.delete("jongro07");

    // Act & Assert
    await expect(service.findStop(stopId)).rejects.toMatchObject({ code: "JONGRO_REGISTRY_UNAVAILABLE", httpStatus: 503 });
  });

  it("serves a local stop by its pole's station id while the route that lists the pole cannot be read", async () => {
    // Arrange
    const { service, data, stopsRepository, registryRepository } = setup();
    (data.stops.find((stop) => stop.id === "hssc-bus-lot") as FixtureStop & { topisIds?: string[] }).topisIds = ["100900221"];
    stopsRepository.storeStops(data);
    registryRepository.routes.delete("jongro07");

    // Act
    const stop = await service.findStop("100900221");

    // Assert
    expect(stop?.id).toBe("hssc-bus-lot");
  });
});

describe("BusStopIndexService.servedRecordOf", () => {
  it("serves a local stop as its config record in the request language, without its map", async () => {
    // Arrange
    const { service } = setup();
    const stop = (await service.findStop("jeongja-exit3"))!;

    // Act
    const record = service.servedRecordOf(stop, "en");

    // Assert
    expect(record).toMatchObject({ id: "jeongja-exit3", name: "Jeongja Stn. Exit 3", subwayStation: { id: "jeongja" } });
    expect(record).not.toHaveProperty("map");
  });

  it("serves none for a TOPIS pole", async () => {
    // Arrange
    const { service } = setup();
    const stop = (await service.findStop("seoul-01592"))!;

    // Act & Assert
    expect(service.servedRecordOf(stop, "ko")).toBeNull();
  });
});

describe("BusStopIndexService.findStop while the registry cannot be read, costing no MongoDB read or error line per stop page", () => {
  const events = (level: "warn" | "error", event: string) => jest.mocked(logger[level]).mock.calls.filter((call) => (call[0] as { event?: string }).event === event);

  it("answers a pole the 503 JONGRO_REGISTRY_UNAVAILABLE on a database error, logs the unread routes, and finds the local stops", async () => {
    // Arrange
    const { service, registryRepository } = setup();
    registryRepository.failWith = new Error("connection timed out");

    // Act & Assert
    await expect(service.findStop("seoul-01592")).rejects.toMatchObject({ code: "JONGRO_REGISTRY_UNAVAILABLE", httpStatus: 503 });
    expect((await service.findStop("hssc-bus-lot"))?.id).toBe("hssc-bus-lot");
    expect(events("error", "bus.stop_index.registry_unread")).toHaveLength(1);
    expect(logText(events("error", "bus.stop_index.registry_unread")[0])).toContain("jongro07");
  });

  it("reads an unread route again only once REGISTRY_RETRY_MS has passed", async () => {
    // Arrange
    const { service, registryRepository } = setup();
    registryRepository.routes.delete("jongro07");

    // Act
    await service.findStop("hssc-bus-lot");
    await service.findStop("nsc-n-center");
    const beforeRetry = events("error", "bus.jongro.registry_missing").length;
    jest.setSystemTime(NOW.getTime() + PAST_REGISTRY_TTL_MS);
    await service.findStop("hssc-bus-lot");

    // Assert
    expect(beforeRetry).toBe(1);
    expect(events("error", "bus.jongro.registry_missing")).toHaveLength(2);
  });

  it("logs a route that stays unread on the retries too, at most once a minute (review F1)", async () => {
    // Arrange
    const { service, registryRepository } = setup();
    registryRepository.failWith = new Error("connection timed out");
    await service.findStop("hssc-bus-lot");

    // Act
    jest.setSystemTime(NOW.getTime() + PAST_REGISTRY_TTL_MS);
    await service.findStop("hssc-bus-lot");
    const withinTheMinute = events("error", "bus.stop_index.registry_unread").length;
    jest.setSystemTime(NOW.getTime() + 2 * PAST_REGISTRY_TTL_MS);
    await service.findStop("hssc-bus-lot");

    // Assert
    expect(withinTheMinute).toBe(1);
    expect(events("error", "bus.stop_index.registry_unread")).toHaveLength(2);
    expect(events("error", "bus.stop_index.registry_unread")[1]![0]).toMatchObject({ routeIds: ["jongro02", "jongro07", "jongro08"], suppressed: 1 });
  });

  it("serves an aliased pole's local stop while the route that lists the pole cannot be read", async () => {
    // Arrange
    const { service, registryRepository } = setup({ aliases: { "hssc-bus-lot": ["01618"] } });
    registryRepository.routes.delete("jongro07");

    // Act
    const stop = await service.findStop("seoul-01618");

    // Assert
    expect(stop?.id).toBe("hssc-bus-lot");
    expect(stop?.routes.map((route) => route.groupId)).toEqual(["campus", "campus"]);
  });

  it("answers the 503, not the 404 that means gone, for a local stop only its aliased pole's unread route serves, by its id and by its pole's", async () => {
    // Arrange
    const { service, stopsRepository, registryRepository, data } = setup();
    data.stops.push({ id: "hssc-jongro-only", name: { ko: "종로 전용", en: "Jongno only", zh: "钟路专用" }, arsIds: ["01616"] } as FixtureStop);
    stopsRepository.storeStops(data);
    registryRepository.routes.delete("jongro07");

    // Act & Assert
    await expect(service.findStop("hssc-jongro-only")).rejects.toMatchObject({ code: "JONGRO_REGISTRY_UNAVAILABLE", httpStatus: 503 });
    await expect(service.findStop("seoul-01616")).rejects.toMatchObject({ code: "JONGRO_REGISTRY_UNAVAILABLE", httpStatus: 503 });
  });

  it("finds that local stop once its route can be read, and answers null for a local stop that aliases nothing", async () => {
    // Arrange
    const { service, stopsRepository, data } = setup();
    data.stops.push({ id: "hssc-jongro-only", name: { ko: "종로 전용", en: "Jongno only", zh: "钟路专용" }, arsIds: ["01616"] } as FixtureStop);
    stopsRepository.storeStops(data);

    // Act
    const stop = await service.findStop("hssc-jongro-only");

    // Assert
    expect(stop?.routes.map((route) => route.groupId)).toEqual(["jongro07"]);
    expect(await service.findStop("hssc-nowhere")).toBeNull();
  });
});

describe("BusStopIndexService stop areas", () => {
  const memberWarnings = () => jest.mocked(logger.warn).mock.calls.filter((call) => (call[0] as { event?: string }).event === "bus.stop_index.stop_area_member_unmatched");

  function setupWithAreas(stopIds: string[]) {
    const context = setup();
    context.stopsRepository.storeStops({ ...context.data, stopAreas: [{ id: "hyehwa-exit1", name: { ko: "혜화역 1번 출구" }, stopIds }] });
    return context;
  }

  function syncJongro08(registryRepository: ReturnType<typeof setup>["registryRepository"], version: string): void {
    registryRepository.routes.get("jongro08")!.stationsVersion = version;
  }

  it("answers each found and listed stop with the area that holds it", async () => {
    // Arrange
    const { service } = setupWithAreas(["hssc-hyehwa-exit1", "seoul-01592"]);

    // Act
    const [found, list] = [await service.findStop("seoul-01592"), await service.listStops()];

    // Assert
    expect(found?.stopAreaId).toBe("hyehwa-exit1");
    expect(list.stops.filter((stop) => stop.stopAreaId !== undefined).map((stop) => [stop.id, stop.stopAreaId])).toEqual([
      ["hssc-hyehwa-exit1", "hyehwa-exit1"],
      ["100900075", "hyehwa-exit1"],
    ]);
    expect(memberWarnings()).toEqual([]);
  });

  it("serves an area without a member the index cannot find, warning of it at most once a minute and never failing the read", async () => {
    // Arrange
    const { service, registryRepository } = setupWithAreas(["hssc-hyehwa-exit1", "seoul-01592", "seoul-99999"]);

    // Act
    const found = await service.findStop("hssc-hyehwa-exit1");
    syncJongro08(registryRepository, "second");
    jest.setSystemTime(NOW.getTime() + PAST_REGISTRY_TTL_MS);
    await service.findStop("hssc-hyehwa-exit1");
    syncJongro08(registryRepository, "third");
    jest.setSystemTime(NOW.getTime() + 2 * PAST_REGISTRY_TTL_MS);
    await service.findStop("hssc-hyehwa-exit1");

    // Assert
    expect(found?.stopAreaId).toBe("hyehwa-exit1");
    expect(memberWarnings()).toHaveLength(2);
    expect(memberWarnings().map((call) => (call[0] as { suppressed: number }).suppressed)).toEqual([0, 1]);
    expect(logText(memberWarnings()[0])).toContain("seoul-99999");
    expect(jest.mocked(logger.error)).not.toHaveBeenCalled();
  });
});

describe("BusStopIndexService.listStops", () => {
  const HSSC_LINE_STOP_IDS = [
    "hssc-basketball-court",
    "hssc-student-center",
    "hssc-main-gate-out",
    "hssc-olympic-hall",
    "hssc-hyehwa-post-office",
    "hssc-hyehwa-exit1",
    "hssc-skku-junction",
    "hssc-main-gate-in",
    "hssc-600th-hall",
  ];
  const idsOf = (list: { stops: Array<{ id: string }> }) => list.stops.map((stop) => stop.id);

  it("lists every stop once, in the index's order: the HSSC line, the shuttle sequences, then each Jongno route's new poles", async () => {
    // Arrange
    const { service } = setup();

    // Act
    const list = await service.listStops();

    // Assert
    const ids = idsOf(list);
    expect(ids.slice(0, HSSC_LINE_STOP_IDS.length)).toEqual(HSSC_LINE_STOP_IDS);
    expect(ids[HSSC_LINE_STOP_IDS.length]).toBe("hssc-bus-lot");
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id === "100900204")).toHaveLength(1);
    expect(ids.indexOf("100900204")).toBeLessThan(ids.indexOf("100900075"));
    expect(list.stops.find((stop) => stop.id === "100900075")!.routes.map((route) => route.groupId)).toEqual(["jongro07", "jongro08"]);
    expect(list.snapshot.revision).toBe(1);
  });

  it("lists an aliased pole once, under the local stop that aliases it", async () => {
    // Arrange
    const { service } = setup({ aliases: { "hssc-bus-lot": ["01618"] } });

    // Act
    const list = await service.listStops();

    // Assert
    expect(idsOf(list)).not.toContain("100900221");
    expect(list.stops.find((stop) => stop.id === "hssc-bus-lot")!.routes.map((route) => route.groupId)).toEqual(["campus", "campus", "jongro07"]);
  });

  it("locates each stop: its own coordinates, else its pole's on the stored route line, else none", async () => {
    // Arrange
    const { service, data, stopsRepository } = setup({ aliases: { "hssc-student-center": ["01618"] } });
    for (const stopId of ["hssc-student-center", "hssc-hyehwa-exit1"]) {
      const withoutCoords: Record<string, unknown> = data.stops.find((stop) => stop.id === stopId)!;
      delete withoutCoords.coords;
    }
    stopsRepository.storeStops(data);

    // Act
    const list = await service.listStops();

    // Assert
    const coordsOf = (stopId: string) => list.stops.find((stop) => stop.id === stopId)!.coords;
    expect(coordsOf("jeongja-exit3")).toEqual({ lat: 37.365499, lng: 127.107906 });
    expect(coordsOf("100900075")).toEqual({ lat: 37.5834729904, lng: 127.0017632862 });
    expect(coordsOf("hssc-student-center")).toEqual({ lat: 37.5874203934, lng: 126.9936746328 });
    expect(coordsOf("hssc-hyehwa-exit1")).toBeNull();
    expect(list.isPartial).toBe(false);
  });

  it("leaves out a missing registry route's poles and marks the list partial", async () => {
    // Arrange
    const { service, registryRepository } = setup();
    registryRepository.routes.delete("jongro07");

    // Act
    const list = await service.listStops();

    // Assert
    expect(idsOf(list)).not.toContain("100900219");
    expect(list.stops.find((stop) => stop.id === "100900075")!.routes.map((route) => route.groupId)).toEqual(["jongro08"]);
    expect(list.isPartial).toBe(true);
  });

  it("lists poles without coordinates, logged once, and marks the list partial when the route lines cannot be read", async () => {
    // Arrange
    const { service, routePaths } = setup();
    routePaths.failWith = new Error("unreadable");

    // Act
    const list = await service.listStops();

    // Assert
    expect(list.stops.find((stop) => stop.id === "100900075")!.coords).toBeNull();
    expect(list.stops.find((stop) => stop.id === "jeongja-exit3")!.coords).toEqual({ lat: 37.365499, lng: 127.107906 });
    expect(list.isPartial).toBe(true);
    expect(jest.mocked(logger.warn).mock.calls.filter((call) => (call[0] as { event?: string }).event === "bus.stop_index.coords_unavailable")).toHaveLength(1);
  });

  it("marks the list partial when a route has no stored line", async () => {
    // Arrange
    const { service, routePaths } = setup();
    routePaths.routePaths = { routePaths: routePaths.routePaths.routePaths.filter((routePath) => routePath.routeId !== "jongro02"), hasMissingRoutes: true };

    // Act
    const list = await service.listStops();

    // Assert
    expect(list.isPartial).toBe(true);
    expect(list.stops.find((stop) => stop.id === "100900075")!.coords).toEqual({ lat: 37.5834729904, lng: 127.0017632862 });
  });

  it("answers the stops' 503 when they were never read", async () => {
    // Arrange
    const { service, stopsRepository } = setup();
    stopsRepository.stored = null;

    // Act & Assert
    await expect(service.listStops()).rejects.toMatchObject({ code: "BUS_STOPS_UNAVAILABLE", httpStatus: 503 });
  });
});

describe("BusStopIndexService with 7800 unlisted", () => {
  const SKKU_TO_SADANG = { id: "nsc-skku-to-sadang", name: { ko: "성균관대학교" }, coords: { lat: 37.297198, lng: 126.9710096 }, topisIds: ["200000162"], campus: "nsc" };

  function setup7800({ isStored }: { isStored: boolean }) {
    const data = busStopsFixture() as unknown as { stops: unknown[] };
    data.stops.push(SKKU_TO_SADANG);
    const registryRepository = storedBusRegistryRepository();
    if (isStored) registryRepository.routes.set("gyeonggi7800", registryDoc7800());
    const routePaths = new FakeBusRoutePathService();
    routePaths.routePaths = { routePaths: [{ routeId: "jongro07", code: "07", ...capturedRoutePathOf("jongro07") }], hasMissingRoutes: false };
    const service = new BusStopIndexService(
      storedBusStopsService(storedBusStopsRepository(data), { now: () => new Date() }),
      storedBusRegistryService(registryRepository),
      asReal<BusRoutePathService>(routePaths),
      { now: () => new Date() },
    );
    return { service, registryRepository };
  }

  it("reads 7800's missing registry document once per REGISTRY_RETRY_MS, not once per request", async () => {
    // Arrange
    const { service, registryRepository } = setup7800({ isStored: false });
    const readsOf7800 = () => registryRepository.readRouteIds.filter((routeId) => routeId === "gyeonggi7800").length;

    // Act
    await service.listStops();
    await service.findStop("nsc-n-center");
    await service.findStop("seoul-01592");
    const withinRetry = readsOf7800();
    jest.setSystemTime(NOW.getTime() + PAST_REGISTRY_TTL_MS);
    await service.findStop("nsc-n-center");

    // Assert
    expect([withinRetry, readsOf7800()]).toEqual([1, 2]);
  });

  it("serves the whole index before 7800's poller stored its stations, logging no unread registry and listing no stop for its alias", async () => {
    // Arrange
    const { service } = setup7800({ isStored: false });

    // Act
    const list = await service.listStops();

    // Assert
    expect(list.isPartial).toBe(false);
    expect(await service.findStop("seoul-27113")).toBeNull();
    expect(jest.mocked(logger.error)).not.toHaveBeenCalled();
    expect(list.stops.find((stop) => stop.id === "nsc-skku-to-sadang")).toBeUndefined();
  });

  it("lists 7800 at the local stop aliasing its 성균관대학교 pole, and adds none of its other poles", async () => {
    // Arrange
    const { service } = setup7800({ isStored: true });

    // Act
    const stop = await service.findStop("nsc-skku-to-sadang");

    // Assert
    expect(stop?.routes).toEqual([
      { kind: "jongro", groupId: "gyeonggi7800", stationIndex: 23, towards: "성균관대역.고용노동부경기지청.율전성당", stationsVersion: registryDoc7800().stationsVersion },
    ]);
    expect(stop?.poles).toEqual([{ arsId: null, topisId: "200000162", stationName: "성균관대학교" }]);
    expect(await service.findStop("seoul-27113")).toBeNull();
    expect((await service.listStops()).stops.filter((each) => each.routes.some((route) => route.groupId === "gyeonggi7800")).map((each) => each.id)).toEqual(["nsc-skku-to-sadang"]);
  });
});

