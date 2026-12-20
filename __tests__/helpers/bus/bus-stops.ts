import fs from "fs";
import path from "path";
import type { BusStopsRepository } from "../../../src/bus/stops/bus-stops.repository";
import type { BusStopsService } from "../../../src/bus/stops/bus-stops.service";
import type { Clock } from "../../../src/infra/clock";
import { FakeBusStopsRepository } from "../fakes/bus/bus-stops.repository.fake";
import { asReal } from "../fakes/public-of";

type ServiceModule = typeof import("../../../src/bus/stops/bus-stops.service");
type StationsModule = typeof import("../../../src/subway/stations/subway-stations.service");

const FIXTURES = path.join(__dirname, "../../nest/bus/fixtures");
const STORED_AT: Clock = { now: () => new Date("2026-10-21T13:52:00.000Z") };

function readFixture(file: string): Record<string, unknown> {
  const data = JSON.parse(fs.readFileSync(path.join(FIXTURES, file), "utf8")) as Record<string, unknown>;
  delete data._about;
  return data;
}

export function busStopsFixture(): Record<string, unknown> {
  return readFixture("bus-stops.dataset.json");
}

export function frozenBusStopsFixture(): Record<string, unknown> {
  return readFixture("bus-stops.frozen.dataset.json");
}

export function storedBusStopsRepository(data: unknown = busStopsFixture()): FakeBusStopsRepository {
  const repository = new FakeBusStopsRepository();
  repository.storeStops(data);
  return repository;
}

export function storedBusStopsService(repository = storedBusStopsRepository(), clock: Clock = STORED_AT): BusStopsService {
  const { BusStopsService: Service } = require("../../../src/bus/stops/bus-stops.service") as ServiceModule;
  const { SubwayStationsService } = require("../../../src/subway/stations/subway-stations.service") as StationsModule;
  return new Service(asReal<BusStopsRepository>(repository), new SubwayStationsService(), clock);
}
