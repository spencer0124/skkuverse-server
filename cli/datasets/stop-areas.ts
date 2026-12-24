import { SERVICE_CONFIG, TOPIS_ROUTES } from "../../src/bus/bus.constants";
import { LANE_STRATEGIES } from "../../src/bus/eta/lane/bus-eta-lane.constants";
import { toRegistryRoute } from "../../src/bus/registry/bus-registry.mapper";
import { toPoleCoords } from "../../src/bus/stop-index/bus-stop-index.mapper";
import { toCanonicalStopId, toStopIndex } from "../../src/bus/stop-index/bus-stop-index.rules";
import type { IndexedStop } from "../../src/bus/stop-index/bus-stop-index.types";
import type { BusStopsData } from "../../src/bus/stops/bus-stops.document";
import { toBusStopsSnapshot } from "../../src/bus/stops/bus-stops.mapper";
import { etaOptIns, toBusStopsIssues } from "../../src/bus/stops/bus-stops.rules";
import type { LatLng } from "../../src/shared/lat-lng.types";
import type { CheckContext, Issue, StoredCollections } from "./catalog-types";
import { SUBWAY_STATION_IDS } from "./subway-network";
import { timetableIssues } from "./stored-timetables";

export interface StopAreaResolution {
  stopIdOf(memberId: string): string | null;
  coordsOf(stopId: string): LatLng | null;
  stopOf(memberId: string): IndexedStop | null;
}

const STOP_AREAS_UNREAD: Issue = {
  path: ["stopAreas"],
  message: "jongro_routes or jongro_route_paths was not read, so the stop areas' members were not checked",
  warning: true,
};

export function stopAreaResolutionOf(
  data: BusStopsData,
  registryDocs: StoredCollections["jongroRoutes"],
  routePathDocs: StoredCollections["jongroRoutePaths"],
): StopAreaResolution {
  const routes = TOPIS_ROUTES.flatMap((route) => registryDocs.filter((doc) => doc._id === route.id).map((doc) => toRegistryRoute(route, doc)));
  const index = toStopIndex(toBusStopsSnapshot({ revision: 0, data: JSON.parse(JSON.stringify(data)) }), routes);
  const catalogStops = new Map(data.stops.map((stop) => [stop.id, stop]));
  return {
    stopIdOf: (memberId) => {
      const stopId = toCanonicalStopId(index, memberId);
      return stopId !== undefined && (catalogStops.has(stopId) || index.stopById.has(stopId)) ? stopId : null;
    },
    coordsOf: (stopId) => catalogStops.get(stopId)?.coords ?? toPoleCoords(index.stopById.get(stopId)?.poles ?? [], routePathDocs),
    stopOf: (memberId) => index.stopById.get(toCanonicalStopId(index, memberId) ?? "") ?? null,
  };
}

export function busStopsIssues(data: BusStopsData, { collectionOf }: CheckContext): Issue[] {
  const [registryDocs, routePathDocs] = [collectionOf("jongroRoutes"), collectionOf("jongroRoutePaths")];
  const stopAreaResolution = registryDocs === null || routePathDocs === null ? undefined : stopAreaResolutionOf(data, registryDocs, routePathDocs);
  const context = {
    knownServiceIds: new Set(Object.keys(SERVICE_CONFIG)),
    optIns: etaOptIns(SERVICE_CONFIG),
    stationIds: new Set(SUBWAY_STATION_IDS),
    laneStrategies: LANE_STRATEGIES,
    stopAreaResolution,
  };
  const unread = stopAreaResolution === undefined && (data.stopAreas ?? []).length > 0 ? [STOP_AREAS_UNREAD] : [];
  return [...toBusStopsIssues(data, context), ...timetableIssues(data.sequences, collectionOf("busSchedules")), ...unread];
}
