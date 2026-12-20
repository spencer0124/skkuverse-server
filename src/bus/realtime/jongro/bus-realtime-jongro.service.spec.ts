// docs/decisions/0012-runtime-roles.md
// docs/decisions/0014-jongro-realtime-from-topis.md
// docs/decisions/0019-bus-live-api.md
jest.mock("../../../infra/logger", () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
}));

import { FakeBusCacheRepository } from "../../../../__tests__/helpers/fakes/bus/bus-cache.repository.fake";
import { FakeBusRealtimeJongroClient } from "../../../../__tests__/helpers/fakes/bus/bus-realtime-jongro.client.fake";
import type { FakeBusRegistryRepository } from "../../../../__tests__/helpers/fakes/bus/bus-registry.repository.fake";
import { storedBusRegistryRepository } from "../../../../__tests__/helpers/bus/bus-registry";
import { jongroArrivalDoc } from "../../../../__tests__/helpers/bus/bus-cache-docs";
import { jongroSighting } from "../../../../__tests__/helpers/bus/jongro-sighting";
import originIdling from "../../../../__tests__/nest/bus/fixtures/jongro02-origin-idling-sightings.json";
import { asReal } from "../../../../__tests__/helpers/fakes/public-of";
import { ROUTE_7800, arrivalDocs7800, registryDoc7800, sightings7800 } from "../../../../__tests__/helpers/bus/topis-7800";
import type { Clock } from "../../../infra/clock";
import logger from "../../../infra/logger";
import { JONGRO_ROUTES } from "../../bus.constants";
import type { JongroArrivalDoc } from "../../cache/bus-cache.document";
import type { BusCacheRepository } from "../../cache/bus-cache.repository";
import { BusCacheService } from "../../cache/bus-cache.service";
import type { BusRegistryRepository } from "../../registry/bus-registry.repository";
import { BusRegistryService } from "../../registry/bus-registry.service";
import type { BusRealtimeJongroClient } from "./bus-realtime-jongro.client";
import { BusRealtimeJongroService } from "./bus-realtime-jongro.service";
import type { JongroBusSighting } from "./bus-realtime-jongro.types";

const jongroRoutes = JONGRO_ROUTES;

const NOW = new Date("2026-10-20T01:00:00Z");
let now = NOW;
const clock: Clock = { now: () => now };
const route = (code: string) => jongroRoutes.find((r) => r.code === code)!;

let client: FakeBusRealtimeJongroClient;
let busCache: FakeBusCacheRepository;
let registryRepository: FakeBusRegistryRepository;
let service: BusRealtimeJongroService;

async function runTickAndFlush(): Promise<PromiseSettledResult<unknown>[]> {
  return Promise.allSettled(jongroRoutes.map((r) => service.refresh(r)));
}

beforeEach(async () => {
  jest.clearAllMocks();
  now = NOW;
  client = new FakeBusRealtimeJongroClient();
  busCache = new FakeBusCacheRepository();
  registryRepository = storedBusRegistryRepository();
  const registry = new BusRegistryService(asReal<BusRegistryRepository>(registryRepository), clock);
  const cache = new BusCacheService(asReal<BusCacheRepository>(busCache));
  service = new BusRealtimeJongroService(asReal<BusRealtimeJongroClient>(client), cache, registry, clock);
});

describe("BusRealtimeJongroService.listArrivals", () => {
  it("initially returns undefined for uninitialized codes", async () => {
    // Act & Assert
    expect(await service.listArrivals("07")).toBeUndefined();
    expect(await service.listArrivals("02")).toBeUndefined();
  });

  it("maps bus list data correctly after a tick", async () => {
    // Arrange
    client.arrivals = [
      {
        stationId: "100900197",
        sequence: "1",
        stationName: "명륜새마을금고",
        carNumber: "5537",
        eventDate: "2024-01-01 12:00:00",
        stationNumber: "01504",
        eta: "3분후[1번째 전]",
        buses: [],
      },
    ];

    // Act
    await runTickAndFlush();

    // Assert
    const result = await service.listArrivals("07");
    expect(result).toHaveLength(1);
    expect(result![0]).toMatchObject({
      stationId: "100900197",
      sequence: "1",
      stationName: "명륜새마을금고",
      carNumber: "5537",
      stationNumber: "01504",
      eta: "3분후[1번째 전]",
    });
    expect(busCache.values.get("jongro_stations_07")).toEqual(result);
  });

  it("replaces the last arrivals when TOPIS lists none", async () => {
    // Arrange
    client.arrivals = [jongroArrivalDoc()];
    await service.refresh(route("07"));
    client.arrivals = [];

    // Act
    await service.refresh(route("07"));

    // Assert
    expect(await service.listArrivals("07")).toEqual([]);
    expect(busCache.values.get("jongro_stations_07")).toEqual([]);
  });
});

describe("BusRealtimeJongroService.findArrivalsEntry", () => {
  it("answers the stored rows with their write instant, and null before a tick", async () => {
    // Arrange
    const before = await service.findArrivalsEntry("07");
    busCache.writtenAt = new Date("2026-10-20T00:59:55Z");
    client.arrivals = [jongroArrivalDoc()];
    await runTickAndFlush();

    // Act
    const entry = await service.findArrivalsEntry("07");

    // Assert
    expect(before).toBeNull();
    expect(entry).toEqual({ value: [jongroArrivalDoc()], updatedAt: new Date("2026-10-20T00:59:55Z") });
  });
});

describe("BusRealtimeJongroService.findPositionsEntry", () => {
  it("answers the stored positions with their write instant", async () => {
    // Arrange
    client.sightings = [jongroSighting({ sectOrd: 6 })];
    await runTickAndFlush();

    // Act
    const entry = await service.findPositionsEntry("07");

    // Assert
    expect(entry?.updatedAt).toEqual(busCache.writtenAt);
    expect(entry?.value.map((position) => [position.vehicleId, position.plainNo])).toEqual([["100000103", "서울74사5537"]]);
  });
});

describe("BusRealtimeJongroService.listPositions", () => {
  it("maps location data with station mapping", async () => {
    // Arrange
    client.sightings = [jongroSighting({ stationId: "100900197", latitude: "37.587", longitude: "126.998", carNumber: "5537", sectOrd: 6 })];

    // Act
    await runTickAndFlush();

    // Assert
    const result = await service.listPositions("07");
    expect(result).toHaveLength(1);
    expect(result![0]).toMatchObject({
      sequence: "6",
      stationName: "명륜새마을금고",
      carNumber: "5537",
      latitude: "37.587",
      longitude: "126.998",
    });
    expect(result![0]!.estimatedTime).toBeDefined();
    expect(busCache.values.get("jongro_locations_07")).toEqual(result);
  });

  it("drops a bus at a stop the registry does not list", async () => {
    // Arrange
    client.sightings = [jongroSighting({ stationId: "999999999", latitude: "37.5", longitude: "126.9", carNumber: "0001" })];

    // Act
    await service.refresh(route("07"));

    // Assert
    expect(await service.listPositions("07")).toEqual([]);
  });

  it("times a bus's dwell at its stop from the first tick that saw it there", async () => {
    // Arrange
    client.sightings = [jongroSighting({ stationId: "100900197", latitude: "37.587", longitude: "126.998", carNumber: "5537", sectOrd: 6 })];
    await service.refresh(route("07"));
    now = new Date(NOW.getTime() + 80_000);

    // Act
    await service.refresh(route("07"));

    // Assert
    expect((await service.listPositions("07"))![0]).toMatchObject({
      estimatedTime: 80,
      eventDate: NOW.toISOString(),
      recordTime: NOW.toISOString(),
    });
  });
});

describe("BusRealtimeJongroService reads after its own tick, because every role reads bus_cache only", () => {
  it("serves no arrivals once the bus_cache entry is gone, though a tick filled the process's memory", async () => {
    // Arrange
    client.arrivals = [jongroArrivalDoc()];
    await service.refresh(route("07"));
    busCache.values.delete("jongro_stations_07");

    // Act
    const arrivals = await service.listArrivals("07");

    // Assert
    expect(arrivals).toBeUndefined();
  });

  it("serves no positions once the bus_cache entry is gone, though a tick filled the process's memory", async () => {
    // Arrange
    client.sightings = [jongroSighting({ stationId: "100900197", sectOrd: 6 })];
    await service.refresh(route("07"));
    busCache.values.delete("jongro_locations_07");

    // Act
    const positions = await service.listPositions("07");

    // Assert
    expect(positions).toBeUndefined();
  });
});

describe("BusRealtimeJongroService.refresh", () => {
  describe("error handling", () => {
    it("rejects each route's tick on an API error; state stays undefined", async () => {
      // Arrange
      client.failWith = new Error("Network error");

      // Act
      const outcomes = await runTickAndFlush();

      // Assert
      expect(outcomes.every((o) => o.status === "rejected")).toBe(true);
      client.failWith = null;
      expect(await service.listArrivals("07")).toBeUndefined();
    });

    it("rejects when the bus_cache write fails", async () => {
      // Arrange
      client.arrivals = [];
      busCache.failWith = new Error("mongo down");

      // Act & Assert
      await expect(service.refresh(route("07"))).rejects.toThrow("mongo down");
    });

    it("writes nothing when TOPIS fails", async () => {
      // Arrange
      client.failWith = new Error("TOPIS error code (jongro 07 location)");

      // Act & Assert
      await expect(service.refresh(route("07"))).rejects.toThrow("TOPIS error code");
      expect([...busCache.values.keys()]).toEqual([]);
    });

    it("handles empty itemList → empty list array", async () => {
      // Arrange
      client.arrivals = [];

      // Act
      await runTickAndFlush();

      // Assert
      expect(await service.listArrivals("07")).toHaveLength(0);
    });
  });
});

describe("BusRealtimeJongroService.refresh with no bus listed, which keeps the key alive with an empty list so a missing key means a stopped poller", () => {
  it("writes both of the route's keys as empty lists", async () => {
    // Arrange
    client.arrivals = [];
    client.sightings = [];

    // Act
    await service.refresh(route("02"));

    // Assert
    expect(Object.fromEntries(busCache.values)).toEqual({ jongro_stations_02: [], jongro_locations_02: [] });
  });
});

describe("BusRealtimeJongroService.refresh and the registry", () => {
  const arrivalsOf = (topisIds: readonly string[]): JongroArrivalDoc[] =>
    topisIds.map((stationId, index) => jongroArrivalDoc({ stationId, sequence: String(index + 1), stationName: `stop ${stationId}`, stationNumber: `0${index}` }));
  const storedIdsOf = (routeId: string) => registryRepository.routes.get(routeId)!.stations.map((station) => station.topisId);

  it("applies a drifted stop list at the third tick, and the next tick places buses by it", async () => {
    // Arrange
    const ids = [...storedIdsOf("jongro07"), "100000999"];
    client.arrivals = arrivalsOf(ids);

    // Act
    for (let i = 0; i < 3; i++) await service.refresh(route("07"));
    client.sightings = [jongroSighting({ stationId: "100000999", latitude: "37.5", longitude: "127.0", carNumber: "0009", turnaroundStationId: undefined, sectOrd: 23 })];
    await service.refresh(route("07"));

    // Assert
    expect(storedIdsOf("jongro07")).toEqual(ids);
    expect((await service.listPositions("07"))!.map((p) => [p.sequence, p.stationName])).toEqual([["23", "stop 100000999"]]);
    expect(new Set(client.positionsRouteIds)).toEqual(new Set([route("07").busRouteId]));
  });

  it("keeps the stored turnaround stop when the position rows name none", async () => {
    // Arrange
    client.arrivals = arrivalsOf([...storedIdsOf("jongro07"), "100000999"]);
    client.sightings = [jongroSighting({ turnaroundStationId: undefined })];

    // Act
    for (let i = 0; i < 3; i++) await service.refresh(route("07"));

    // Assert
    expect(registryRepository.routes.get("jongro07")!.turnaroundTopisId).toBe("100900028");
  });

  it("still writes both keys when the registry holds a change", async () => {
    // Arrange
    client.arrivals = arrivalsOf(storedIdsOf("jongro07").map((id, index) => (index < 10 ? `OTHER${index}` : id)));

    // Act
    for (let i = 0; i < 3; i++) await service.refresh(route("07"));

    // Assert
    expect(storedIdsOf("jongro07")[0]).toBe("100900220");
    expect(busCache.values.get("jongro_stations_07")).toHaveLength(22);
    expect(busCache.values.get("jongro_locations_07")).toEqual([]);
  });

  it("Overnight: keeps each stop's last-known first and last run on the route while TOPIS lists no rows", async () => {
    // Arrange
    const hours = { firstTm: "2026-10-20T06:00:00+09:00", lastTm: "2026-10-20T22:40:00+09:00" };
    client.arrivals = arrivalsOf(storedIdsOf("jongro08")).map((row) => ({ ...row, ...hours }));
    await service.refresh(route("08"));
    client.arrivals = [];

    // Act
    await service.refresh(route("08"));

    // Assert
    expect(busCache.values.get("jongro_stations_08")).toEqual([]);
    expect((await service.listServiceHours("jongro08")).slice(0, 2)).toEqual([
      { sequence: 1, ...hours },
      { sequence: 2, ...hours },
    ]);
    expect(registryRepository.serviceHoursWrites).toBe(1);
  });
});

describe("BusRealtimeJongroService.refresh for a route with no registry document, which a fresh database gets from TOPIS through the poller, not a snapshot", () => {
  const TURNAROUND_08 = "100000153";
  const arrivalsOf = (topisIds: readonly string[]): JongroArrivalDoc[] =>
    topisIds.map((stationId, index) => jongroArrivalDoc({ stationId, sequence: String(index + 1), stationName: `stop ${stationId}`, stationNumber: `0${index}` }));
  let stored08: string[];

  beforeEach(() => {
    stored08 = registryRepository.routes.get("jongro08")!.stations.map((station) => station.topisId);
    registryRepository.routes.delete("jongro08");
    client.arrivals = arrivalsOf(stored08);
    client.sightings = [jongroSighting({ stationId: stored08[3]!, sectOrd: 4, turnaroundStationId: TURNAROUND_08 })];
  });

  const refreshSettled = (): Promise<unknown> => service.refresh(route("08")).then(() => "resolved", (err: unknown) => err);

  it("fetches both lists, writes no bus_cache key and rejects as bootstrapping", async () => {
    // Act
    const outcome = service.refresh(route("08"));

    // Assert
    await expect(outcome).rejects.toMatchObject({ name: "BusRegistryBootstrappingError", routeId: "jongro08", observationCount: 1 });
    expect(new Set(client.positionsRouteIds)).toEqual(new Set([route("08").busRouteId]));
    expect([...busCache.values.keys()]).toEqual([]);
    expect(registryRepository.routes.has("jongro08")).toBe(false);
  });

  it("rejects the ticks before the insert and resolves the one that inserts", async () => {
    // Act
    const outcomes: unknown[] = [];
    for (let i = 0; i < 3; i++) outcomes.push(await refreshSettled());

    // Assert
    expect(outcomes.slice(0, 2)).toMatchObject([{ name: "BusRegistryBootstrappingError" }, { name: "BusRegistryBootstrappingError" }]);
    expect(outcomes[2]).toBe("resolved");
    expect(registryRepository.routes.has("jongro08")).toBe(true);
  });

  it("inserts the route from TOPIS at the third tick, and the next tick writes both keys by it", async () => {
    // Act
    for (let i = 0; i < 3; i++) await refreshSettled();
    const keysAfterThird = [...busCache.values.keys()];
    await service.refresh(route("08"));

    // Assert
    expect(keysAfterThird).toEqual([]);
    expect(registryRepository.routes.get("jongro08")).toMatchObject({ turnaroundTopisId: TURNAROUND_08 });
    expect(registryRepository.routes.get("jongro08")!.stations.map((station) => station.topisId)).toEqual(stored08);
    expect(busCache.values.get("jongro_stations_08")).toHaveLength(stored08.length);
    expect((await service.listPositions("08"))!.map((p) => p.sequence)).toEqual(["4"]);
  });

  it("inserts nothing at night, when no bus names a turnaround stop", async () => {
    // Arrange
    client.sightings = [];

    // Act
    const outcomes: unknown[] = [];
    for (let i = 0; i < 3; i++) outcomes.push(await refreshSettled());

    // Assert
    expect(outcomes).toMatchObject([1, 2, 3].map(() => ({ name: "BusRegistryBootstrappingError", observationCount: 0 })));
    expect(registryRepository.routes.has("jongro08")).toBe(false);
    expect([...busCache.values.keys()]).toEqual([]);
  });

  it("still rejects when TOPIS fails", async () => {
    // Arrange
    client.failWith = new Error("TOPIS error code (jongro 08 list)");

    // Act & Assert
    await expect(service.refresh(route("08"))).rejects.toThrow("TOPIS error code");
    expect(registryRepository.routes.has("jongro08")).toBe(false);
  });
});

describe("BusRealtimeJongroService.refresh vehicle tracking", () => {
  const idle18 = (observedAt: string, sectDist = 0.043) =>
    jongroSighting({
      stationId: "100900204",
      latitude: "37.588444",
      longitude: "126.990028",
      carNumber: "5512",
      plainNo: "서울74사5512",
      turnaroundStationId: "100900121",
      vehicleId: "100000018",
      sectOrd: 1,
      sectDist,
      fullSectDist: 0.259,
      isAtStop: false,
      observedAt,
    });
  const stationaryOf = async () => (await service.listPositions("02"))!.map((p) => p.isStationary);

  it("stores each bus's vehicle fields at its section ord", async () => {
    // Arrange
    client.sightings = [idle18("2026-10-17T19:11:40+09:00")];

    // Act
    await service.refresh(route("02"));

    // Assert
    expect(busCache.values.get("jongro_locations_02")).toEqual([
      {
        sequence: "1",
        stationName: "성균관대학교",
        carNumber: "5512",
        plainNo: "서울74사5512",
        eventDate: NOW.toISOString(),
        estimatedTime: 0,
        stationId: "100900204",
        latitude: "37.588444",
        longitude: "126.990028",
        recordTime: NOW.toISOString(),
        vehicleId: "100000018",
        sectDist: 0.043,
        fullSectDist: 0.259,
        isAtStop: false,
        observedAt: "2026-10-17T19:11:40+09:00",
        isStationary: false,
      },
    ]);
  });

  it("places a bus at the loop end by its section ord, not the stop's first ord", async () => {
    // Arrange
    client.sightings = [idle18("2026-10-17T19:11:40+09:00", 0)];
    client.sightings[0]!.sectOrd = 27;

    // Act
    await service.refresh(route("02"));

    // Assert
    expect((await service.listPositions("02"))!.map((p) => p.sequence)).toEqual(["27"]);
  });

  it("marks a vehicle stationary at its second observation without a move", async () => {
    // Arrange
    client.sightings = [idle18("2026-10-17T19:11:40+09:00")];
    await service.refresh(route("02"));
    client.sightings = [idle18("2026-10-17T19:11:58+09:00")];

    // Act
    await service.refresh(route("02"));

    // Assert
    expect(await stationaryOf()).toEqual([true]);
  });

  it("does not mark it stationary after a 12 m move", async () => {
    // Arrange
    client.sightings = [idle18("2026-10-17T19:14:40+09:00", 0.044)];
    await service.refresh(route("02"));
    client.sightings = [idle18("2026-10-17T19:14:58+09:00", 0.056)];

    // Act
    await service.refresh(route("02"));

    // Assert
    expect(await stationaryOf()).toEqual([false]);
  });

  it("forgets every vehicle on a restart, so the first observation is never stationary", async () => {
    // Arrange
    client.sightings = [idle18("2026-10-17T19:11:40+09:00")];
    await service.refresh(route("02"));
    const registry = new BusRegistryService(asReal<BusRegistryRepository>(registryRepository), clock);
    service = new BusRealtimeJongroService(asReal<BusRealtimeJongroClient>(client), new BusCacheService(asReal<BusCacheRepository>(busCache)), registry, clock);
    client.sightings = [idle18("2026-10-17T19:11:58+09:00")];

    // Act
    await service.refresh(route("02"));

    // Assert
    expect(await stationaryOf()).toEqual([false]);
  });

  it("forgets a vehicle missing from a tick", async () => {
    // Arrange
    client.sightings = [idle18("2026-10-17T19:11:40+09:00")];
    await service.refresh(route("02"));
    client.sightings = [];
    await service.refresh(route("02"));
    client.sightings = [idle18("2026-10-17T19:12:19+09:00")];

    // Act
    await service.refresh(route("02"));

    // Assert
    expect(await stationaryOf()).toEqual([false]);
  });

  it("keeps each route's vehicles apart", async () => {
    // Arrange
    client.sightings = [idle18("2026-10-17T19:11:40+09:00")];
    await service.refresh(route("02"));
    client.sightings = [jongroSighting({ vehicleId: "100000018", sectOrd: 1, stationId: "100900220", sectDist: 0.2, observedAt: "2026-10-17T19:11:58+09:00" })];
    await service.refresh(route("07"));
    client.sightings = [idle18("2026-10-17T19:11:58+09:00")];

    // Act
    await service.refresh(route("02"));

    // Assert
    expect(await stationaryOf()).toEqual([true]);
  });
});

describe("BusRealtimeJongroService.refresh origin idling, where the still-across-two-observations rule alone served an idling bus as running", () => {
  const { firstAtOrigin, creepingOut, leftOrigin } = originIdling.vehicle100000018;
  const stationaryAcross = async (ticks: JongroBusSighting[]) => {
    const stationary: boolean[] = [];
    for (const sighting of ticks) {
      client.sightings = [sighting];
      await service.refresh(route("02"));
      stationary.push((await service.listPositions("02"))![0]!.isStationary);
    }
    return stationary;
  };

  it("marks a vehicle at the origin with lastStTm 0 stationary at its first observation", async () => {
    // Act
    const stationary = await stationaryAcross([firstAtOrigin]);

    // Assert
    expect(stationary).toEqual([true]);
  });

  it("keeps a vehicle stationary while TOPIS repeats its observation time at the origin", async () => {
    // Act
    const stationary = await stationaryAcross(originIdling.frozen2009);

    // Assert
    expect(stationary).toEqual([true, false, true]);
  });

  it("does not mark a vehicle creeping 23 m out of the origin stationary, and marks it again after 8 m", async () => {
    // Act
    const stationary = await stationaryAcross(creepingOut);

    // Assert
    expect(stationary).toEqual([true, false, true]);
  });

  it("does not mark a vehicle stationary once it left the origin", async () => {
    // Act
    const stationary = await stationaryAcross([creepingOut[2]!, leftOrigin]);

    // Assert
    expect(stationary).toEqual([true, false]);
  });
});

describe("BusRealtimeJongroService.refresh time at a stop", () => {
  const sighting58 = (sectOrd: number, stationId: string, isAtStop: boolean, observedAt: string, sectDist = 0) =>
    jongroSighting({ stationId, carNumber: "2008", vehicleId: "100000058", sectOrd, sectDist, fullSectDist: 0.135, isAtStop, observedAt });
  const atStopSinceAcross = async (ticks: JongroBusSighting[]) => {
    const since: Array<string | undefined> = [];
    for (const sighting of ticks) {
      client.sightings = [sighting];
      await service.refresh(route("02"));
      since.push((await service.listPositions("02"))![0]!.atStopSince);
    }
    return since;
  };

  it("keeps the first observation at a stop while the vehicle stays there, and none once it moves on", async () => {
    // Act
    const since = await atStopSinceAcross([
      sighting58(18, "100900189", false, "2026-10-18T18:08:20+09:00", 0.016),
      sighting58(19, "100900131", true, "2026-10-18T18:08:33+09:00"),
      sighting58(19, "100900131", true, "2026-10-18T18:08:49+09:00", 0.044),
      sighting58(19, "100900131", false, "2026-10-18T18:10:05+09:00", 0.044),
    ]);

    // Assert
    expect(since).toEqual([undefined, "2026-10-18T18:08:33+09:00", "2026-10-18T18:08:33+09:00", undefined]);
  });

  it("forgets it on a restart, so the next observation at the stop starts the count", async () => {
    // Arrange
    client.sightings = [sighting58(19, "100900131", true, "2026-10-18T18:08:33+09:00")];
    await service.refresh(route("02"));
    const registry = new BusRegistryService(asReal<BusRegistryRepository>(registryRepository), clock);
    service = new BusRealtimeJongroService(asReal<BusRealtimeJongroClient>(client), new BusCacheService(asReal<BusCacheRepository>(busCache)), registry, clock);

    // Act
    const since = await atStopSinceAcross([sighting58(19, "100900131", true, "2026-10-18T18:08:49+09:00", 0.044)]);

    // Assert
    expect(since).toEqual(["2026-10-18T18:08:49+09:00"]);
  });
});

describe("BusRealtimeJongroService.refresh over 7800's capture", () => {
  it("stores its 80 arrival rows and 15 buses under its code, each bus on a stored station, and warns nothing", async () => {
    // Arrange
    registryRepository.routes.set("gyeonggi7800", registryDoc7800());
    client.arrivals = arrivalDocs7800();
    client.sightings = sightings7800();

    // Act
    await service.refresh(ROUTE_7800);

    // Assert
    expect((busCache.values.get("jongro_stations_7800") as JongroArrivalDoc[]).length).toBe(80);
    expect(busCache.values.get("jongro_locations_7800") as unknown[]).toHaveLength(15);
    expect(client.positionsRouteIds).toEqual(["200000150"]);
    const logged = [...jest.mocked(logger.warn).mock.calls, ...jest.mocked(logger.error).mock.calls].map(([fields]) => (fields as { event?: string }).event);
    expect(logged).toEqual([]);
  });
});

