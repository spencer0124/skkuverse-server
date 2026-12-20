/**
 * docs/decisions/0015-campus-shuttles.md
 * docs/decisions/0022-journey-and-call-spec.md
 */
jest.mock("../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
import { capturedRoutePathOf } from "../../../__tests__/helpers/bus/bus-route-path";
import { storedBusRegistryRepository, storedBusRegistryService } from "../../../__tests__/helpers/bus/bus-registry";
import { busStopsFixture, storedBusStopsRepository, storedBusStopsService } from "../../../__tests__/helpers/bus/bus-stops";
import { storedBusScheduleEndedService } from "../../../__tests__/helpers/bus/bus-schedule-ended";
import { commuteTermVersions } from "../../../__tests__/helpers/bus/shuttle-facts";
import { FakeBusRoutePathService } from "../../../__tests__/helpers/fakes/bus/bus-route-path.service.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { BusRoutePathService } from "../route-path/bus-route-path.service";
import { BusStopIndexService } from "../stop-index/bus-stop-index.service";
import { BusStopListService } from "./bus-stop-list.service";

const NOW = new Date("2026-10-23T05:00:00.000Z");
const PAST_DATASET_TTL_MS = 61_000;

function setup(...termVersions: Array<Record<string, any>>) {
  const stopsRepository = storedBusStopsRepository();
  const registryRepository = storedBusRegistryRepository();
  const routePaths = new FakeBusRoutePathService();
  routePaths.routePaths = {
    routePaths: ["02", "07", "08"].map((code) => ({ routeId: `jongro${code}`, code, ...capturedRoutePathOf(`jongro${code}`) })),
    hasMissingRoutes: false,
  };
  const clock = { now: () => new Date() };
  const index = new BusStopIndexService(storedBusStopsService(stopsRepository, clock), storedBusRegistryService(registryRepository), asReal<BusRoutePathService>(routePaths), clock);
  return { service: new BusStopListService(index, storedBusScheduleEndedService(clock, ...termVersions)), stopsRepository, registryRepository };
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

const AFTER_COMMUTE_PILOT = new Date("2026-12-21T01:00:00.000Z");
const serviceIdsOf = (list: { data: { stops: Array<{ routes: Array<{ kind: string; serviceId?: string }> }> } }) => [
  ...new Set(list.data.stops.flatMap((stop) => stop.routes.flatMap((route) => (route.kind === "timetable" ? [route.serviceId] : [])))),
];

afterEach(() => {
  jest.useRealTimers();
});

describe("BusStopListService.listStops", () => {
  it("names each stop in every language as a request in it is served: a catalog stop by its record, a pole by its Korean name", async () => {
    const { service } = setup();

    const { data } = await service.listStops();

    const nameOf = (stopId: string) => data.stops.find((stop) => stop.id === stopId)?.name;
    expect(nameOf("jeongja-exit3")).toEqual({ ko: "정자역 3번 출구", en: "Jeongja Stn. Exit 3", zh: "亭子站 3号出口" });
    expect(nameOf("hssc-hyehwa-exit1")).toEqual({ ko: "혜화역 1번출구", en: "Hyehwa Station (Shuttle Bus Stop)", zh: "Hyehwa Station (Shuttle Bus Stop)" });
    expect(nameOf("100900204")).toEqual({ ko: "성균관대학교", en: "성균관대학교", zh: "성균관대학교" });
  });

  it("is public for five minutes, tagged by its body", async () => {
    const { service } = setup();

    const first = await service.listStops();
    const second = await service.listStops();

    expect(first.cacheControl).toBe("public, max-age=300");
    expect(first.etag).toMatch(/^"stops-[0-9a-f]{32}"$/);
    expect(second.etag).toBe(first.etag);
  });

  it("is public for a minute while a registry route is unread", async () => {
    const { service, registryRepository } = setup();
    registryRepository.routes.delete("jongro07");

    const list = await service.listStops();

    expect(list.cacheControl).toBe("public, max-age=60");
    expect(list.data.stops.map((stop) => stop.id)).not.toContain("100900219");
  });

  it("moves its ETag once a push files a stop under a campus", async () => {
    const { service, stopsRepository } = setup();
    const before = await service.listStops();
    const pushed = busStopsFixture() as { stops: Array<{ id: string; campus?: string }> };
    pushed.stops.find((stop) => stop.id === "nsc-n-center")!.campus = "nsc";
    stopsRepository.storeStops(pushed);
    jest.setSystemTime(NOW.getTime() + PAST_DATASET_TTL_MS);

    const after = await service.listStops();

    expect(before.data.stops.find((stop) => stop.id === "nsc-n-center")!.campus).toBeNull();
    expect(after.data.stops.find((stop) => stop.id === "nsc-n-center")!.campus).toBe("nsc");
    expect(after.etag).not.toBe(before.etag);
  });

  it("moves its ETag once a push groups stops into an area, and again when it changes the area's id", async () => {
    const { service, stopsRepository } = setup();
    const before = await service.listStops();
    const area = { id: "hyehwa-exit1", name: { ko: "혜화역 1번 출구" }, stopIds: ["hssc-hyehwa-exit1", "seoul-01592"] };
    stopsRepository.storeStops({ ...busStopsFixture(), stopAreas: [area] });
    jest.setSystemTime(NOW.getTime() + PAST_DATASET_TTL_MS);
    const grouped = await service.listStops();
    stopsRepository.storeStops({ ...busStopsFixture(), stopAreas: [{ ...area, id: "hyehwa" }] });
    jest.setSystemTime(NOW.getTime() + 2 * PAST_DATASET_TTL_MS);

    const renamed = await service.listStops();

    const areaOf = (list: typeof before, stopId: string) => list.data.stops.find((stop) => stop.id === stopId)!.stopAreaId;
    expect([areaOf(before, "100900075"), areaOf(grouped, "100900075"), areaOf(renamed, "hssc-hyehwa-exit1"), areaOf(renamed, "hssc-bus-lot")]).toEqual([null, "hyehwa-exit1", "hyehwa", null]);
    expect(new Set([before.etag, grouped.etag, renamed.etag]).size).toBe(3);
  });

  it("answers the stops' 503 when they were never read", async () => {
    const { service, stopsRepository } = setup();
    stopsRepository.stored = null;

    await expect(service.listStops()).rejects.toMatchObject({ code: "BUS_STOPS_UNAVAILABLE", httpStatus: 503 });
  });
});

describe("BusStopListService.listStops with ended shuttle services", () => {
  it("leaves out an ended service's routes, and a stop only it served, and keeps the other services", async () => {
    jest.setSystemTime(AFTER_COMMUTE_PILOT);
    const { service } = setup(...commuteTermVersions("jeongja"));

    const list = await service.listStops();

    const stopIds = list.data.stops.map((stop) => stop.id);
    expect(serviceIdsOf(list)).not.toContain("commute-jeongja");
    expect(serviceIdsOf(list)).toEqual(expect.arrayContaining(["commute-jamsil", "campus-inja"]));
    expect(stopIds).not.toContain("jeongja-exit3");
    expect(stopIds).toEqual(expect.arrayContaining(["jamsil-exit4", "nsc-n-center"]));
  });

  it("keeps a stop other services still serve, with only their routes", async () => {
    jest.setSystemTime(AFTER_COMMUTE_PILOT);
    const { service } = setup(...commuteTermVersions("jeongja"));

    const list = await service.listStops();

    const center = list.data.stops.find((stop) => stop.id === "nsc-n-center")!;
    const timetableIds = center.routes.flatMap((route) => (route.kind === "timetable" ? [route.serviceId] : []));
    expect(timetableIds).toContain("commute-jamsil");
    expect(timetableIds).not.toContain("commute-jeongja");
  });

  it("keeps every service while its next record lies ahead", async () => {
    jest.setSystemTime(AFTER_COMMUTE_PILOT);
    const { service } = setup(...commuteTermVersions("jeongja", { nextStartsOn: "2027-03-02" }));

    const list = await service.listStops();

    expect(serviceIdsOf(list)).toContain("commute-jeongja");
    expect(list.data.stops.map((stop) => stop.id)).toContain("jeongja-exit3");
  });

  it("keeps every service while no subject has published, and moves its ETag once one ends", async () => {
    jest.setSystemTime(AFTER_COMMUTE_PILOT);

    const unpublished = await setup().service.listStops();
    const ended = await setup(...commuteTermVersions("jeongja")).service.listStops();

    expect(serviceIdsOf(unpublished)).toContain("commute-jeongja");
    expect(ended.etag).not.toBe(unpublished.etag);
  });
});
