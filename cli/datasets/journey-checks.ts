import { toTopisRideIssue } from "../../src/bus/departures/topis/bus-departures-topis.rules";
import type { JourneyRoutesData } from "../../src/journey/journey.document";
import { toJourneyRoutesIssues } from "../../src/journey/journey.rules";
import type { JourneyCatalog } from "../../src/journey/journey.types";
import { toPlaceIssues } from "../../src/journey/places/journey-places.rules";
import type { LatLng } from "../../src/shared/lat-lng.types";
import { toRideTimetableIssue } from "../../src/subway/timetable/departures/subway-timetable-departures.rules";
import type { CheckContext, Issue, StoredCollections } from "./catalog-types";
import { stopAreaResolutionOf } from "./stop-areas";
import { PLATFORM_IDS_BY_STATION, SUBWAY_STATION_IDS } from "./subway-network";

type Building = StoredCollections["buildings"][number];

function toLatLng(location: Building["location"]): LatLng | null {
  const coordinates = location?.coordinates;
  return Array.isArray(coordinates) ? { lat: coordinates[1], lng: coordinates[0] } : null;
}

function journeyCatalogOf({ storedOf, collectionOf }: CheckContext): JourneyCatalog {
  const busStops = storedOf("bus-stops");
  const [registryDocs, routePathDocs, buildings] = [collectionOf("jongroRoutes"), collectionOf("jongroRoutePaths"), collectionOf("buildings")];
  const resolution = busStops && registryDocs && routePathDocs ? stopAreaResolutionOf(busStops, registryDocs, routePathDocs) : null;
  const localCoords = new Map((busStops?.stops ?? []).map((stop) => [stop.id, stop.coords ?? null]));
  const stopCoordsOf = (id: string): LatLng | null | undefined => {
    if (resolution === null) return localCoords.has(id) ? localCoords.get(id) : undefined;
    const stopId = resolution.stopIdOf(id);
    return stopId === null ? undefined : resolution.coordsOf(stopId);
  };
  const stationCoords = storedOf("subway-station-coords");
  const timetables = storedOf("subway-timetables");
  return {
    stopCoordsOf: busStops && stopCoordsOf,
    sequencesByService: busStops && (busStops.sequences as JourneyCatalog["sequencesByService"]),
    buildingCoords: buildings && new Map(buildings.map((doc) => [String(doc._id), toLatLng(doc.location)])),
    stationCoords: new Map(SUBWAY_STATION_IDS.map((id) => [id, stationCoords?.stations[id] ?? null])),
    platformIdsByStation: PLATFORM_IDS_BY_STATION,
    subwayRideIssueOf: timetables && ((ride) => toRideTimetableIssue(timetables, ride)),
    topisRideIssueOf: resolution && ((ride) => toTopisRideIssue(resolution.stopOf, ride)),
  };
}

export function journeyRoutesIssues(data: JourneyRoutesData, context: CheckContext): Issue[] {
  const journeyCatalog = journeyCatalogOf(context);
  return [...toJourneyRoutesIssues(data, journeyCatalog), ...toPlaceIssues(data, journeyCatalog)];
}
