import fs from "node:fs";
import path from "node:path";
import type { DatasetName } from "../../../cli/datasets/catalog";
import type { Json, JsonObject } from "../../../cli/kinds/kind";
import { subwayTimetableFixtureFiles } from "../subway/timetables";

const FIXTURES = path.join(__dirname, "../../nest");

function fixture(relativePath: string): Json {
  const { _about, ...data } = JSON.parse(fs.readFileSync(path.join(FIXTURES, relativePath), "utf8")) as JsonObject;
  void _about;
  return data;
}

const withStopArea = (busStops: Json): Json => ({
  ...(busStops as JsonObject),
  topis: { "01220": { name: { en: "Hyehwa" } } },
  stopAreas: [{ id: "main-gate", name: { ko: "정문" }, stopIds: ["hssc-main-gate", "100900001"] }],
});

export const DATA: Record<DatasetName, () => Json> = {
  "app-platform-gates": () => fixture("app-config/fixtures/app-platform-gates.dataset.json"),
  "bus-lane-corridor": () => fixture("bus/fixtures/bus-lane-corridor.dataset.json"),
  "bus-service-notices": () => fixture("bus/fixtures/bus-service-notices.dataset.json"),
  "bus-stops": () => withStopArea(fixture("bus/fixtures/bus-stops.dataset.json")),
  "campus-banners": () => fixture("ui/fixtures/campus-banners.dataset.json"),
  games: () => fixture("games/fixtures/games.dataset.json"),
  "home-layout": () => fixture("ui/fixtures/home-layout.dataset.json"),
  "hssc-route-line": () => fixture("bus/fixtures/hssc-route-line.dataset.json"),
  "jongro-route-attributes": () => fixture("bus/fixtures/jongro-route-attributes.dataset.json"),
  "journey-routes": () => fixture("journey/fixtures/journey-routes.dataset.json"),
  "map-layer-sets": () => fixture("map/fixtures/map-layer-sets.dataset.json"),
  miniapps: () => fixture("miniapps/fixtures/miniapps.dataset.json"),
  "skku-rest-days": () => fixture("calendar/fixtures/skku-rest-days.dataset.json"),
  "subway-station-coords": () => fixture("subway/fixtures/subway-station-coords.dataset.json"),
  "subway-timetables": () => JSON.parse(JSON.stringify(Object.fromEntries(subwayTimetableFixtureFiles().map(({ file, table }) => [path.basename(file, ".json"), table])))),
  "subway-topology": () => fixture("subway/fixtures/subway-topology.dataset.json"),
  "taxi-pool-places": () => fixture("taxi-pool/fixtures/taxi-pool-places.dataset.json"),
  "transit-layout": () => fixture("ui/fixtures/transit-layout.dataset.json"),
};
