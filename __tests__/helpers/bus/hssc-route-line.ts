import fs from "fs";
import path from "path";
import type { HsscRouteLineData } from "../../../src/bus/hssc-route-line/bus-hssc-route-line.types";
import { FakeBusHsscRouteLineRepository } from "../fakes/bus/bus-hssc-route-line.repository.fake";

const FIXTURE = path.join(__dirname, "../../nest/bus/fixtures/hssc-route-line.dataset.json");

export function hsscRouteLineFixture(): HsscRouteLineData {
  const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as HsscRouteLineData & { _about?: string };
  delete data._about;
  return data;
}

export function storedHsscRouteLineRepository(): FakeBusHsscRouteLineRepository {
  const repository = new FakeBusHsscRouteLineRepository();
  repository.storeRouteLine(hsscRouteLineFixture());
  return repository;
}
