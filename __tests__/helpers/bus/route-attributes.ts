import fs from "fs";
import path from "path";
import type { BusRouteAttributesRepository } from "../../../src/bus/route-attributes/bus-route-attributes.repository";
import type { BusRouteAttributesService } from "../../../src/bus/route-attributes/bus-route-attributes.service";
import type { JongroRouteAttributesData } from "../../../src/bus/route-attributes/bus-route-attributes.types";
import type { Clock } from "../../../src/infra/clock";
import { FakeBusRouteAttributesRepository } from "../fakes/bus/bus-route-attributes.repository.fake";
import { asReal } from "../fakes/public-of";

type ServiceModule = typeof import("../../../src/bus/route-attributes/bus-route-attributes.service");

const FIXTURE = path.join(__dirname, "../../nest/bus/fixtures/jongro-route-attributes.dataset.json");
const STORED_AT: Clock = { now: () => new Date("2026-10-20T03:00:00.000Z") };

export function routeAttributesFixture(): JongroRouteAttributesData {
  const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as JongroRouteAttributesData & { _about?: string };
  delete data._about;
  return data;
}

export function storedRouteAttributesRepository(data: JongroRouteAttributesData = routeAttributesFixture()): FakeBusRouteAttributesRepository {
  const repository = new FakeBusRouteAttributesRepository();
  repository.storeAttributes(data);
  return repository;
}

export function storedRouteAttributesService(repository = storedRouteAttributesRepository(), clock: Clock = STORED_AT): BusRouteAttributesService {
  const { BusRouteAttributesService: Service } = require("../../../src/bus/route-attributes/bus-route-attributes.service") as ServiceModule;
  return new Service(asReal<BusRouteAttributesRepository>(repository), clock);
}
