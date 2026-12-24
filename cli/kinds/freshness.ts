import { APP_CONFIG_CACHE_CONTROL } from "../../src/app-config/app-config.constants";
import { ESTIMATES_MAX_AGE_S } from "../../src/bus/bus.constants";
import { CONFIG_CACHE_CONTROL } from "../../src/bus/config/bus-config.constants";
import { LIVE_ESTIMATE_INTERVAL_MS } from "../../src/bus/eta/live/bus-eta-live.constants";
import { SMART_SCHEDULE_MAX_AGE_S } from "../../src/bus/eta/smart/bus-eta-smart.constants";
import { REGISTRY_TTL_MS } from "../../src/bus/registry/bus-registry.constants";
import { WEEK_CACHE_TTL_MS } from "../../src/bus/schedule/bus-schedule.constants";
import { STOP_LIST_CACHE_CONTROL } from "../../src/bus/stop-list/bus-stop-list.constants";
import { GAMES_CACHE_CONTROL } from "../../src/games/games.constants";
import { JOURNEY_ROUTES_CACHE_CONTROL, PLAN_CACHE_TTL_MS } from "../../src/journey/routes/journey-routes.constants";
import { EVENT_CACHE_CONTROL, EVENT_CACHE_TTL_MS } from "../../src/map/map.constants";
import { TRANSIT_CACHE_CONTROL } from "../../src/map/transit/map-transit.constants";
import { REGISTRY_CACHE_CONTROL } from "../../src/miniapps/catalog/miniapps-catalog.constants";
import { DATASET_CACHE_TTL_MS } from "../../src/shared/dataset.constants";
import { ARRIVALS_CACHE_CONTROL } from "../../src/subway/arrivals/subway-arrivals.constants";
import { STATION_LIST_CACHE_CONTROL } from "../../src/subway/station-list/subway-station-list.constants";
import { TAXI_POOL_CACHE_CONTROL } from "../../src/taxi-pool/taxi-pool.constants";
import { UI_CACHE_CONTROL } from "../../src/ui/ui.constants";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

const kept = (...cacheControls: string[]): number => Math.max(...cacheControls.map((header) => Number(/max-age=(\d+)/.exec(header)?.[1]) * SECOND_MS));

const inDataset = (...cacheControls: string[]): number => DATASET_CACHE_TTL_MS + kept(...cacheControls);

const SCHEDULE_MS = SMART_SCHEDULE_MAX_AGE_S * SECOND_MS;

export const UNSEEN_MS: Readonly<Record<string, number>> = {
  "home-banners": inDataset(UI_CACHE_CONTROL),
  "home-sections": inDataset(UI_CACHE_CONTROL),
  "campus-banners": inDataset(UI_CACHE_CONTROL),
  "transit-tab": inDataset(UI_CACHE_CONTROL),
  "shuttle-exception": WEEK_CACHE_TTL_MS + SCHEDULE_MS,
  "shuttle-notice": DATASET_CACHE_TTL_MS + SCHEDULE_MS,
  "shuttle-route": inDataset(CONFIG_CACHE_CONTROL),
  "rest-day": DATASET_CACHE_TTL_MS + SCHEDULE_MS,
  stop: inDataset(CONFIG_CACHE_CONTROL, STOP_LIST_CACHE_CONTROL),
  "stop-area": inDataset(STOP_LIST_CACHE_CONTROL),
  "hssc-stations": inDataset(CONFIG_CACHE_CONTROL),
  "jongro-route": inDataset(CONFIG_CACHE_CONTROL),
  "jongro-stop": inDataset(CONFIG_CACHE_CONTROL, STOP_LIST_CACHE_CONTROL),
  "jongro-stop-list": REGISTRY_TTL_MS + kept(CONFIG_CACHE_CONTROL, STOP_LIST_CACHE_CONTROL),
  "hssc-path": inDataset(TRANSIT_CACHE_CONTROL),
  "bus-lane-path": DATASET_CACHE_TTL_MS + LIVE_ESTIMATE_INTERVAL_MS + ESTIMATES_MAX_AGE_S * SECOND_MS,
  "station-pin": inDataset(ARRIVALS_CACHE_CONTROL, STATION_LIST_CACHE_CONTROL),
  "subway-timetable": inDataset(ARRIVALS_CACHE_CONTROL),
  "subway-topology": inDataset(ARRIVALS_CACHE_CONTROL),
  "journey-routes": inDataset(JOURNEY_ROUTES_CACHE_CONTROL) + PLAN_CACHE_TTL_MS,
  festival: inDataset(EVENT_CACHE_CONTROL) + EVENT_CACHE_TTL_MS,
  "festival-places": EVENT_CACHE_TTL_MS + kept(EVENT_CACHE_CONTROL),
  "festival-window": EVENT_CACHE_TTL_MS + kept(EVENT_CACHE_CONTROL),
  "mini-app": inDataset(REGISTRY_CACHE_CONTROL, UI_CACHE_CONTROL),
  game: inDataset(GAMES_CACHE_CONTROL, UI_CACHE_CONTROL),
  "taxi-place": inDataset(TAXI_POOL_CACHE_CONTROL),
  "taxi-place-order": inDataset(TAXI_POOL_CACHE_CONTROL),
  "app-version": inDataset(APP_CONFIG_CACHE_CONTROL),
};

export function durationText(ms: number): string {
  if (ms >= HOUR_MS) return Math.round(ms / HOUR_MS) === 1 ? "an hour" : `${Math.round(ms / HOUR_MS)} hours`;
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  return minutes === 1 ? "a minute" : `${minutes} minutes`;
}
