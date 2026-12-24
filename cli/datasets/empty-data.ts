import type { Json } from "../kinds/kind";
import type { DatasetName } from "./catalog";

/** What a dataset nobody has stored yet starts from; null where one thing is the whole dataset. */
export const EMPTY_DATA: Readonly<Record<DatasetName, Json>> = {
  "app-platform-gates": {},
  "bus-lane-corridor": null,
  "bus-service-notices": { services: {} },
  "bus-stops": { stops: [], sequences: {} },
  "campus-banners": null,
  games: { games: [] },
  "home-layout": { version: 1, sections: [] },
  "hssc-route-line": null,
  "jongro-route-attributes": { routes: {} },
  "journey-routes": null,
  "map-layer-sets": { layerSets: [] },
  miniapps: { index: { version: 1, miniApps: [] }, details: {} },
  "skku-rest-days": {},
  "subway-station-coords": { stations: {} },
  "subway-timetables": {},
  "subway-topology": null,
  "taxi-pool-places": { places: [] },
  "transit-layout": null,
};
