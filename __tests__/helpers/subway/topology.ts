import fs from "fs";
import path from "path";
import type { Clock } from "../../../src/infra/clock";
import { SUBWAY_NETWORK } from "../../../src/subway/subway.constants";
import type { SubwayRegistry } from "../../../src/subway/subway.types";
import { toSubwayRegistry } from "../../../src/subway/topology/subway-topology.mapper";
import type { SubwayTopologyRepository } from "../../../src/subway/topology/subway-topology.repository";
import type { SubwayTopologyService } from "../../../src/subway/topology/subway-topology.service";
import type { SubwayTopologyData } from "../../../src/subway/topology/subway-topology.types";
import { FakeSubwayTopologyRepository } from "../fakes/subway/subway-topology.repository.fake";
import { asReal } from "../fakes/public-of";

type ServiceModule = typeof import("../../../src/subway/topology/subway-topology.service");

const FIXTURE = path.join(__dirname, "../../nest/subway/fixtures/subway-topology.dataset.json");
const STORED_AT: Clock = { now: () => new Date("2026-10-20T03:00:00.000Z") };

export function subwayTopologyFixture(): SubwayTopologyData {
  const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as SubwayTopologyData & { _about?: string };
  delete data._about;
  return data;
}

export function subwayRegistryFixture(): SubwayRegistry {
  return toSubwayRegistry(SUBWAY_NETWORK, subwayTopologyFixture());
}

export function storedSubwayTopologyRepository(data: SubwayTopologyData = subwayTopologyFixture()): FakeSubwayTopologyRepository {
  const repository = new FakeSubwayTopologyRepository();
  repository.storeTopology(data);
  return repository;
}

export function storedSubwayTopologyService(repository = storedSubwayTopologyRepository(), clock: Clock = STORED_AT): SubwayTopologyService {
  const { SubwayTopologyService: Service } = require("../../../src/subway/topology/subway-topology.service") as ServiceModule;
  return new Service(asReal<SubwayTopologyRepository>(repository), clock);
}
