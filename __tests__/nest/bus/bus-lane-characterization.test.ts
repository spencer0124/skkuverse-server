// docs/decisions/0011-test-strategy.md
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Db as MongoDb } from "mongodb";
import { UpstreamError } from "../../../src/infra/upstream.error";
import type { LanePosition } from "../../../src/bus/eta/probe/bus-eta-probe.types";
import { FakeBusEtaProbeClient } from "../../helpers/fakes/bus/bus-eta-probe.client.fake";
import { FakeBusEtaTravelClient } from "../../helpers/fakes/bus/bus-eta-travel.client.fake";
import { APP_BOOT_TIMEOUT_MS, MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const { buildDocuments, parseTimetableFile } = require("../../../scripts/lib/campus-schedule-file");
const store = require("../../../scripts/lib/datasets/store");

type BuildBusPollerApp = typeof import("../../helpers/bus/bus-poller-app")["buildBusPollerApp"];
type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type Registry = typeof import("../../../src/scheduling/poller-registry.service")["PollerRegistryService"];
type BusLaneCorridorHelpers = typeof import("../../helpers/bus/bus-lane-corridor");
type BusStopsHelpers = typeof import("../../helpers/bus/bus-stops");
type ScheduleContentHelpers = typeof import("../../helpers/bus/schedule-content");
type RestDaysHelpers = typeof import("../../helpers/calendar/rest-days");

const at = (hhmm: string, seconds = 0): Date => new Date(new Date(`2026-10-23T${hhmm}:00+09:00`).getTime() + seconds * 1000);

const TIMETABLE = {
  semester: "2026-2",
  effectiveFrom: "2026-08-31",
  routeTypes: ["regular", "hakbu"],
  patterns: [
    {
      patternId: "friday",
      days: [5],
      serviceIds: ["campus-inja"],
      entries: [
        { time: "14:00", routeType: "hakbu", busCount: 1, notes: null, stopTimes: ["14:00", null] },
        { time: "21:30", routeType: "regular", busCount: 1, notes: null, stopTimes: ["21:30", null] },
      ],
    },
    {
      patternId: "friday-jain",
      days: [5],
      serviceIds: ["campus-jain"],
      entries: [{ time: "16:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["16:00", null] }],
    },
  ],
};

const STOPS = [
  { lat: 37.587367, lng: 126.993643 },
  { lat: 37.292298, lng: 126.975057 },
];
const ENTRY = { lat: 37.512474, lng: 127.015177 };
const EXIT = { lat: 37.292547, lng: 127.102684 };
const JAIN_STOPS = [
  { lat: 37.292536, lng: 126.975077 },
  { lat: 37.587258, lng: 126.993904 },
];
const NORTHBOUND_ENTRY = { lat: 37.292515, lng: 127.104096 };
const NORTHBOUND_EXIT = { lat: 37.51248, lng: 127.01536 };
const ROUTE_TIMES = { stopOffsetsSec: [0, 4380], legsSec: [900, 2400, 1080] };
const CAR_OFFSETS_SEC = [0, 5040];
const PROBE_ROUTE_IDS = ["200000205", "228000174", "228000175"];

const POSITIONS_1250: Record<string, LanePosition[]> = {
  "200000205": [{ vehId: "8800-1", lat: 37.512052, lng: 127.015332, sectOrd: 46, dataTm: at("12:49", 15) }],
  "228000174": [{ vehId: "5000-1", lat: 37.448212, lng: 127.054112, sectOrd: 77, dataTm: at("12:49", 15) }],
  "228000175": [{ vehId: "5005-1", lat: 37.388798, lng: 127.102302, sectOrd: 68, dataTm: at("12:49", 15) }],
};
const POSITIONS_1300: Record<string, LanePosition[]> = {
  "200000205": [{ vehId: "8800-1", lat: 37.455513, lng: 127.047499, sectOrd: 49, dataTm: at("12:59", 15) }],
  "228000174": [{ vehId: "5000-1", lat: 37.397689, lng: 127.10061, sectOrd: 80, dataTm: at("12:59", 15) }],
  "228000175": [{ vehId: "5005-1", lat: 37.32589, lng: 127.103519, sectOrd: 72, dataTm: at("12:59", 15) }],
};

const POSITIONS_1450: Record<string, LanePosition[]> = {
  "200000205": [{ vehId: "8800-2", lat: 37.455513, lng: 127.047499, sectOrd: 24, dataTm: at("14:49", 15) }],
  "228000174": [{ vehId: "5000-2", lat: 37.397689, lng: 127.10061, sectOrd: 50, dataTm: at("14:49", 15) }],
  "228000175": [{ vehId: "5005-2", lat: 37.32589, lng: 127.103519, sectOrd: 40, dataTm: at("14:49", 15) }],
};
const POSITIONS_1500: Record<string, LanePosition[]> = {
  "200000205": [{ vehId: "8800-2", lat: 37.512052, lng: 127.015332, sectOrd: 17, dataTm: at("14:59", 15) }],
  "228000174": [{ vehId: "5000-2", lat: 37.448212, lng: 127.054112, sectOrd: 44, dataTm: at("14:59", 15) }],
  "228000175": [{ vehId: "5005-2", lat: 37.388798, lng: 127.102302, sectOrd: 34, dataTm: at("14:59", 15) }],
};

let mongod: TestMongod;
let db: Db;
let config: Config;
let buildBusPollerApp: BuildBusPollerApp;
let PollerRegistryService: Registry;
let busDb: MongoDb;
let content: MongoDb;
let app: NestExpressApplication | undefined;

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  buildBusPollerApp = (require("../../helpers/bus/bus-poller-app") as { buildBusPollerApp: BuildBusPollerApp }).buildBusPollerApp;
  PollerRegistryService = (require("../../../src/scheduling/poller-registry.service") as { PollerRegistryService: Registry }).PollerRegistryService;
  busDb = db.getClient().db(config.mongo.dbName);
  await busDb.collection("bus_schedules").insertMany(buildDocuments(parseTimetableFile(TIMETABLE)));
  content = db.getClient().db(config.content.dbName);
  const { serviceNoticesFixture } = require("../../helpers/bus/schedule-content") as ScheduleContentHelpers;
  const { restDaysFixture } = require("../../helpers/calendar/rest-days") as RestDaysHelpers;
  const storedBy = { by: "characterization@example.com", now: at("00:00") };
  await store.create(content, "bus-service-notices", serviceNoticesFixture(), storedBy);
  await store.create(content, "skku-rest-days", restDaysFixture(), storedBy);
  const { corridorFixture } = require("../../helpers/bus/bus-lane-corridor") as BusLaneCorridorHelpers;
  await store.create(content, "bus-lane-corridor", corridorFixture(), storedBy);
  const { busStopsFixture } = require("../../helpers/bus/bus-stops") as BusStopsHelpers;
  await store.create(content, "bus-stops", busStopsFixture(), storedBy);
}, MONGOD_START_TIMEOUT_MS);

afterEach(async () => {
  await app?.close();
  app = undefined;
  jest.restoreAllMocks();
  await busDb.collection("shuttle_eta").deleteMany({});
  await busDb.collection("bus_lane_spans").deleteMany({});
});

afterAll(async () => {
  try {
    await clearCollections(busDb);
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

interface LivePoller {
  naver: FakeBusEtaTravelClient;
  topis: FakeBusEtaProbeClient;
  tickAt(now: Date): Promise<unknown>;
}

async function bootLivePoller(): Promise<LivePoller> {
  const ticks = new Map<string, () => unknown>();
  jest.spyOn(PollerRegistryService.prototype, "registerPoller").mockImplementation((fn, _intervalMs, name) => {
    ticks.set(name, fn);
  });
  let now = at("00:00");
  const naver = new FakeBusEtaTravelClient();
  naver.routeTimes = ROUTE_TIMES;
  naver.offsetsSec = CAR_OFFSETS_SEC;
  const topis = new FakeBusEtaProbeClient();
  app = await buildBusPollerApp({ naver, topis, clock: { now: () => now } });
  const tick = ticks.get("shuttle-eta-live");
  if (!tick) throw new Error("shuttle-eta-live was not registered");
  return {
    naver,
    topis,
    tickAt: async (instant) => {
      now = instant;
      return tick();
    },
  };
}

const setPositions = (topis: FakeBusEtaProbeClient, positions: Record<string, LanePosition[]>): void => {
  topis.positionsByRoute = new Map(Object.entries(positions));
};

const storedLiveValues = () => busDb.collection("shuttle_eta").find({ kind: "live" }).sort({ _id: 1 }).toArray();
const storedSpans = () => busDb.collection("bus_lane_spans").find({}).sort({ _id: 1 }).toArray();

describe("the shuttle-eta-live tick on a bus-lane run in its window", () => {
  it("primes the probe at 12:50 and stores the 14:00 hakbu run's bus-lane value at 13:00, with its corridor diagnostics", async () => {
    // Arrange
    const poller = await bootLivePoller();
    setPositions(poller.topis, POSITIONS_1250);
    await expect(poller.tickAt(at("12:50"))).resolves.toEqual({ calls: 0, written: 0 });
    setPositions(poller.topis, POSITIONS_1300);

    // Act
    const result = await poller.tickAt(at("13:00"));

    // Assert
    expect(result).toEqual({ calls: 1, written: 1 });
    expect(await storedLiveValues()).toEqual([
      {
        _id: "campus-inja|hakbu|2026-10-23|14:00|live",
        kind: "live",
        serviceId: "campus-inja",
        routeType: "hakbu",
        date: "2026-10-23",
        time: "14:00",
        departAt: at("14:00"),
        offsetsSec: [0, 4246],
        source: "naver",
        fetchedAt: at("13:00"),
        travel: { model: "busLane", corridorCarSec: 2400, corridorSec: 2266, spanCount: 3, coverage: 0.7942588759275636 },
        expiresAt: new Date("2026-10-31T05:00:00.000Z"),
      },
    ]);
    expect(await storedSpans()).toEqual([
      {
        _id: "200000205|8800-1|2026-10-23T03:49:15.000Z|2026-10-23T03:59:15.000Z",
        routeId: "200000205",
        vehId: "8800-1",
        direction: "southbound",
        fromAlongM: 993.4908464921809,
        toAlongM: 7993.079216989263,
        fromAt: at("12:49", 15),
        toAt: at("12:59", 15),
        speedKmh: 41.9975302229825,
        expiresAt: new Date("2027-01-21T03:59:15.000Z"),
      },
      {
        _id: "228000174|5000-1|2026-10-23T03:49:15.000Z|2026-10-23T03:59:15.000Z",
        routeId: "228000174",
        vehId: "5000-1",
        direction: "southbound",
        fromAlongM: 8993.038405623973,
        toAlongM: 15990.96158753413,
        fromAt: at("12:49", 15),
        toAt: at("12:59", 15),
        speedKmh: 41.987539091460945,
        expiresAt: new Date("2027-01-21T03:59:15.000Z"),
      },
      {
        _id: "228000175|5005-1|2026-10-23T03:49:15.000Z|2026-10-23T03:59:15.000Z",
        routeId: "228000175",
        vehId: "5005-1",
        direction: "southbound",
        fromAlongM: 16990.86639475468,
        toAlongM: 23990.78176748001,
        fromAt: at("12:49", 15),
        toAt: at("12:59", 15),
        speedKmh: 41.999492236351976,
        expiresAt: new Date("2027-01-21T03:59:15.000Z"),
      },
    ]);
    expect(poller.naver.calls.map((call) => call.points)).toEqual([
      [
        { at: STOPS[0], kind: "stop" },
        { at: ENTRY, kind: "via" },
        { at: EXIT, kind: "via" },
        { at: STOPS[1], kind: "stop" },
      ],
    ]);
    expect(poller.topis.calls.map((call) => [call.routeId, call.now])).toEqual([
      ...PROBE_ROUTE_IDS.map((routeId) => [routeId, at("12:50")]),
      ...PROBE_ROUTE_IDS.map((routeId) => [routeId, at("13:00")]),
    ]);
  }, APP_BOOT_TIMEOUT_MS);
});

describe("the shuttle-eta-live tick on a run past the lane hours", () => {
  it("stores the 21:30 run's car value at 20:30, with no travel model and no position request", async () => {
    // Arrange
    const poller = await bootLivePoller();
    setPositions(poller.topis, POSITIONS_1300);

    // Act
    const result = await poller.tickAt(at("20:30"));

    // Assert
    expect(result).toEqual({ calls: 1, written: 1 });
    expect(await storedLiveValues()).toEqual([
      {
        _id: "campus-inja|regular|2026-10-23|21:30|live",
        kind: "live",
        serviceId: "campus-inja",
        routeType: "regular",
        date: "2026-10-23",
        time: "21:30",
        departAt: at("21:30"),
        offsetsSec: CAR_OFFSETS_SEC,
        source: "naver",
        fetchedAt: at("20:30"),
        expiresAt: new Date("2026-10-31T12:30:00.000Z"),
      },
    ]);
    expect(poller.naver.calls.map((call) => call.points)).toEqual([STOPS]);
    expect(poller.topis.calls).toEqual([]);
  }, APP_BOOT_TIMEOUT_MS);
});

describe("the shuttle-eta-live tick when the position requests fail", () => {
  it("stores the 14:00 run's car-route value with travel model car at 13:00, then rejects with the TOPIS error", async () => {
    // Arrange
    const poller = await bootLivePoller();
    const outage = new UpstreamError("TOPIS outage (getBusPosByRtid 228000175, 503)", "topis", { failure: { kind: "outage", status: 503 } });
    poller.topis.failWith = outage;

    // Act
    const outcome = await Promise.resolve(poller.tickAt(at("13:00"))).then(
      () => null,
      (err: unknown) => err,
    );

    // Assert
    expect(outcome).toBe(outage);
    expect(await storedLiveValues()).toEqual([
      {
        _id: "campus-inja|hakbu|2026-10-23|14:00|live",
        kind: "live",
        serviceId: "campus-inja",
        routeType: "hakbu",
        date: "2026-10-23",
        time: "14:00",
        departAt: at("14:00"),
        offsetsSec: CAR_OFFSETS_SEC,
        source: "naver",
        fetchedAt: at("13:00"),
        travel: { model: "car" },
        expiresAt: new Date("2026-10-31T05:00:00.000Z"),
      },
    ]);
    expect(poller.naver.calls.map((call) => call.points)).toEqual([
      [
        { at: STOPS[0], kind: "stop" },
        { at: ENTRY, kind: "via" },
        { at: EXIT, kind: "via" },
        { at: STOPS[1], kind: "stop" },
      ],
      STOPS,
    ]);
    expect(poller.topis.calls.map((call) => call.routeId).sort()).toEqual(PROBE_ROUTE_IDS);
  }, APP_BOOT_TIMEOUT_MS);
});

describe("the shuttle-eta-live tick on a northbound bus-lane run in its window", () => {
  it("primes the probe at 14:50 and stores the 16:00 campus-jain run's bus-lane value at 15:00, with its corridor diagnostics", async () => {
    // Arrange
    const poller = await bootLivePoller();
    setPositions(poller.topis, POSITIONS_1450);
    await expect(poller.tickAt(at("14:50"))).resolves.toEqual({ calls: 0, written: 0 });
    setPositions(poller.topis, POSITIONS_1500);

    // Act
    const result = await poller.tickAt(at("15:00"));

    // Assert
    expect(result).toEqual({ calls: 1, written: 1 });
    expect(await storedLiveValues()).toEqual([
      {
        _id: "campus-jain|regular|2026-10-23|16:00|live",
        kind: "live",
        serviceId: "campus-jain",
        routeType: "regular",
        date: "2026-10-23",
        time: "16:00",
        departAt: at("16:00"),
        offsetsSec: [0, 4246],
        source: "naver",
        fetchedAt: at("15:00"),
        travel: { model: "busLane", corridorCarSec: 2400, corridorSec: 2266, spanCount: 3, coverage: 0.7942525567585754 },
        expiresAt: new Date("2026-10-31T07:00:00.000Z"),
      },
    ]);
    expect(await storedSpans()).toEqual([
      {
        _id: "200000205|8800-2|2026-10-23T05:49:15.000Z|2026-10-23T05:59:15.000Z",
        routeId: "200000205",
        vehId: "8800-2",
        direction: "northbound",
        fromAlongM: 7993.079216989263,
        toAlongM: 993.4908464921809,
        fromAt: at("14:49", 15),
        toAt: at("14:59", 15),
        speedKmh: 41.9975302229825,
        expiresAt: new Date("2027-01-21T05:59:15.000Z"),
      },
      {
        _id: "228000174|5000-2|2026-10-23T05:49:15.000Z|2026-10-23T05:59:15.000Z",
        routeId: "228000174",
        vehId: "5000-2",
        direction: "northbound",
        fromAlongM: 15990.96158753413,
        toAlongM: 8993.038405623973,
        fromAt: at("14:49", 15),
        toAt: at("14:59", 15),
        speedKmh: 41.987539091460945,
        expiresAt: new Date("2027-01-21T05:59:15.000Z"),
      },
      {
        _id: "228000175|5005-2|2026-10-23T05:49:15.000Z|2026-10-23T05:59:15.000Z",
        routeId: "228000175",
        vehId: "5005-2",
        direction: "northbound",
        fromAlongM: 23990.78176748001,
        toAlongM: 16990.86639475468,
        fromAt: at("14:49", 15),
        toAt: at("14:59", 15),
        speedKmh: 41.999492236351976,
        expiresAt: new Date("2027-01-21T05:59:15.000Z"),
      },
    ]);
    expect(poller.naver.calls.map((call) => call.points)).toEqual([
      [
        { at: JAIN_STOPS[0], kind: "stop" },
        { at: NORTHBOUND_ENTRY, kind: "via" },
        { at: NORTHBOUND_EXIT, kind: "via" },
        { at: JAIN_STOPS[1], kind: "stop" },
      ],
    ]);
    expect(poller.topis.calls.map((call) => [call.routeId, call.now])).toEqual([
      ...PROBE_ROUTE_IDS.map((routeId) => [routeId, at("14:50")]),
      ...PROBE_ROUTE_IDS.map((routeId) => [routeId, at("15:00")]),
    ]);
  }, APP_BOOT_TIMEOUT_MS);
});
