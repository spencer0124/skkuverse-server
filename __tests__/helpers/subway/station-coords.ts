import fs from "fs";
import path from "path";
import type { Clock } from "../../../src/infra/clock";
import type { SubwayStationCoordsRepository } from "../../../src/subway/station-coords/subway-station-coords.repository";
import type { SubwayStationCoordsService } from "../../../src/subway/station-coords/subway-station-coords.service";
import type { SubwayStationCoordsData } from "../../../src/subway/station-coords/subway-station-coords.types";
import { FakeSubwayStationCoordsRepository } from "../fakes/subway/subway-station-coords.repository.fake";
import { asReal } from "../fakes/public-of";

type ServiceModule = typeof import("../../../src/subway/station-coords/subway-station-coords.service");

const FIXTURE = path.join(__dirname, "../../nest/subway/fixtures/subway-station-coords.dataset.json");
const STORED_AT: Clock = { now: () => new Date("2026-10-20T03:00:00.000Z") };

export function stationCoordsFixture(): SubwayStationCoordsData {
  const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as SubwayStationCoordsData & { _about?: string };
  delete data._about;
  return data;
}

export function storedStationCoordsRepository(data: SubwayStationCoordsData = stationCoordsFixture()): FakeSubwayStationCoordsRepository {
  const repository = new FakeSubwayStationCoordsRepository();
  repository.storeCoords(data);
  return repository;
}

export function storedStationCoordsService(repository = storedStationCoordsRepository(), clock: Clock = STORED_AT): SubwayStationCoordsService {
  const { SubwayStationCoordsService: Service } = require("../../../src/subway/station-coords/subway-station-coords.service") as ServiceModule;
  return new Service(asReal<SubwayStationCoordsRepository>(repository), clock);
}
