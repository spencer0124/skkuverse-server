import { appPlatformGatesDataset } from "../../src/app-config/app-config.schema";
import { JONGRO_ROUTES, SERVICE_CONFIG, SLUG_LETTER_PATTERN } from "../../src/bus/bus.constants";
import { toBusGroupIds } from "../../src/bus/config/bus-config.mapper";
import { corridorIssues } from "../../src/bus/eta/lane/bus-eta-lane.rules";
import { laneCorridorDataset } from "../../src/bus/eta/lane/bus-eta-lane.schema";
import { toRouteLineIssues } from "../../src/bus/hssc-route-line/bus-hssc-route-line.rules";
import { hsscRouteLineDataset } from "../../src/bus/hssc-route-line/bus-hssc-route-line.schema";
import { toRouteAttributesIssues } from "../../src/bus/route-attributes/bus-route-attributes.rules";
import { jongroRouteAttributesDataset } from "../../src/bus/route-attributes/bus-route-attributes.schema";
import { serviceNoticesReferences } from "../../src/bus/schedule-content/bus-schedule-content.rules";
import { busServiceNoticesDataset } from "../../src/bus/schedule-content/bus-schedule-content.schema";
import { toPoleArsId } from "../../src/bus/stop-index/bus-stop-index.rules";
import { busStopsReferences } from "../../src/bus/stops/bus-stops.rules";
import { busStopsDataset } from "../../src/bus/stops/bus-stops.schema";
import { skkuRestDaysDataset } from "../../src/calendar/calendar.schema";
import { gameIdsOf, toGameOriginIssues, toTakenIdIssues } from "../../src/games/games.rules";
import { gamesFile } from "../../src/games/games.schema";
import { GAME_ID_BY_FIRST_PARTY_ORIGIN, MINIAPP_ID_BY_FIRST_PARTY_ORIGIN, WEB_ORIGIN } from "../../src/infra/origins";
import { journeyRoutesReferences } from "../../src/journey/journey.rules";
import { journeyRoutesDataset } from "../../src/journey/journey.schema";
import { layerSetsDataset } from "../../src/map/layer-set/map-layer-set.schema";
import { toMiniAppRegistry } from "../../src/miniapps/miniapps.mapper";
import { isSingleEmoji, toRegistryIssues } from "../../src/miniapps/miniapps.rules";
import { checkedRegistry } from "../../src/miniapps/miniapps.schema";
import { parseMiniAppTarget } from "../../src/shared/miniapp-target.util";
import { WEBVIEW_ORIGIN } from "../../src/shared/webview-origin.constants";
import { toStationCoordsIssues } from "../../src/subway/station-coords/subway-station-coords.rules";
import { subwayStationCoordsDataset } from "../../src/subway/station-coords/subway-station-coords.schema";
import { toTimetableKey } from "../../src/subway/timetable/subway-timetable.rules";
import type { Timetable } from "../../src/subway/timetable/subway-timetable.types";
import { timetableFile } from "../../src/subway/timetable/subway-timetable.schema";
import { subwayTopologyDataset } from "../../src/subway/topology/subway-topology.schema";
import { placesDataset } from "../../src/taxi-pool/taxi-pool.schema";
import { campusBannerReferences, toCampusBannerIssues } from "../../src/ui/campus/ui-campus.rules";
import { campusBannersFile } from "../../src/ui/campus/ui-campus.schema";
import { homeLayoutReferences, toHomeLayoutIssues } from "../../src/ui/home/ui-home.rules";
import { homeLayoutFile } from "../../src/ui/home/ui-home.schema";
import { toTransitLayoutIssues, transitLayoutReferences } from "../../src/ui/transit/ui-transit.rules";
import { transitLayoutFile } from "../../src/ui/transit/ui-transit.schema";
import type { MiniAppRegistry } from "../../src/ui/ui.types";
import { checkCatalogShape } from "./catalog-shape";
import type { CheckContext, CollectionSpec, DocumentEntry, IdSource, PartedEntry, StoredCollections } from "./catalog-types";
import { journeyRoutesIssues } from "./journey-checks";
import { busStopsIssues } from "./stop-areas";
import { splitExpired } from "./stored-timetables";
import { CAMPUSLESS_STATION_IDS, SUBWAY_PLATFORM_IDS, SUBWAY_STATION_IDS, timetablesIssues, topologyIssues, trainChanges } from "./subway-network";

const GRAMMAR = { parseTarget: parseMiniAppTarget };

function codeHeldSource(owner: string, ids: readonly string[]): IdSource {
  const known = new Set(ids);
  return { owner, has: (id) => known.has(id), ids: () => [...ids] };
}

function registryOf({ storedOf }: CheckContext): MiniAppRegistry {
  const stored = storedOf("miniapps");
  if (stored !== null) return toMiniAppRegistry(stored, 0, WEB_ORIGIN);
  return { isRegistered: () => true, isKnownMiniAppTarget: (value) => parseMiniAppTarget(value) !== null, parseTarget: parseMiniAppTarget, isSingleEmoji };
}

const document = <T>(entry: DocumentEntry<T>): DocumentEntry<T> => entry;
const parted = <P>(entry: PartedEntry<P>): PartedEntry<P> => entry;
const collection = <N extends keyof StoredCollections>(spec: CollectionSpec<StoredCollections[N][number]>): CollectionSpec => spec as CollectionSpec;

const BUS_GROUP_IDS = toBusGroupIds(JONGRO_ROUTES);
const JONGRO_ROUTE_IDS = JONGRO_ROUTES.map((route) => route.id);

export const CATALOG = checkCatalogShape({
  collections: {
    buildings: collection<"buildings">({
      database: "MONGO_BUILDING_DB_NAME",
      name: "buildings",
      projection: { _id: 1, location: 1 },
      keyOf: (doc) => String(doc._id),
    }),
    busSchedules: collection<"busSchedules">({
      database: "MONGO_DB_NAME_BUS_CAMPUS",
      name: "bus_schedules",
      projection: { _id: 0, serviceId: 1, patternId: 1, effectiveUntil: 1, "entries.time": 1, "entries.routeType": 1, "entries.stopTimes": 1 },
      keyOf: (doc) => `${doc.serviceId}/${doc.patternId}`,
      splitExpired,
    }),
    jongroRoutes: collection<"jongroRoutes">({
      database: "MONGO_DB_NAME_BUS_CAMPUS",
      name: "jongro_routes",
      projection: { stations: 1, turnaroundTopisId: 1, stationsVersion: 1 },
      keyOf: (doc) => doc._id,
    }),
    jongroRoutePaths: collection<"jongroRoutePaths">({
      database: "MONGO_DB_NAME_BUS_CAMPUS",
      name: "jongro_route_paths",
      projection: { "stations.topisId": 1, "stations.lat": 1, "stations.lng": 1 },
      keyOf: (doc) => doc._id,
    }),
  },
  sources: {
    busGroups: codeHeldSource("src/bus", BUS_GROUP_IDS),
    subwayStations: codeHeldSource("src/subway", SUBWAY_STATION_IDS),
    busServices: codeHeldSource("src/bus", Object.keys(SERVICE_CONFIG)),
    jongroRoutes: codeHeldSource("src/bus", JONGRO_ROUTE_IDS),
    subwayPlatforms: codeHeldSource("src/subway", SUBWAY_PLATFORM_IDS),
  },
  datasets: {
    miniapps: document({
      owner: "src/miniapps",
      schema: checkedRegistry,
      issuesOf: (registry, { storedOf }) => [
        ...toRegistryIssues(registry, { owners: MINIAPP_ID_BY_FIRST_PARTY_ORIGIN, webviewOrigin: WEBVIEW_ORIGIN }),
        ...toTakenIdIssues(
          registry.index.miniApps.map((entry, position) => ({ id: entry.id, path: ["index", "miniApps", position, "id"] })),
          (storedOf("games")?.games ?? []).map((game) => game.id),
          "games",
        ),
      ],
      referencesOf: () => [],
      idsOf: ({ index }) => index.miniApps.map((entry) => entry.id),
    }),
    games: document({
      owner: "src/games",
      schema: gamesFile,
      issuesOf: (games, { storedOf }) => [
        ...toTakenIdIssues(
          gameIdsOf(games),
          (storedOf("miniapps")?.index.miniApps ?? []).map((entry) => entry.id),
          "miniapps",
        ),
        ...toGameOriginIssues(games, GAME_ID_BY_FIRST_PARTY_ORIGIN),
      ],
      referencesOf: () => [],
      idsOf: ({ games }) => games.map((game) => game.id),
    }),
    "taxi-pool-places": document({ owner: "src/taxi-pool", schema: placesDataset, referencesOf: () => [] }),
    "app-platform-gates": document({ owner: "src/app-config", schema: appPlatformGatesDataset, referencesOf: () => [] }),
    "home-layout": document({
      owner: "src/ui/home",
      schema: homeLayoutFile,
      issuesOf: (layout, context) => toHomeLayoutIssues(layout, registryOf(context)),
      referencesOf: (layout) => homeLayoutReferences(layout, GRAMMAR),
    }),
    "campus-banners": document({
      owner: "src/ui/campus",
      schema: campusBannersFile,
      issuesOf: (banners, context) => toCampusBannerIssues(banners, registryOf(context)),
      referencesOf: (banners) => campusBannerReferences(banners, GRAMMAR),
    }),
    "transit-layout": document({
      owner: "src/ui/transit",
      schema: transitLayoutFile,
      issuesOf: (layout, context) =>
        toTransitLayoutIssues(layout, {
          busGroupIds: BUS_GROUP_IDS,
          stationIds: SUBWAY_STATION_IDS,
          campuslessStationIds: CAMPUSLESS_STATION_IDS,
          registry: registryOf(context),
        }),
      referencesOf: (layout) => transitLayoutReferences(layout, GRAMMAR),
    }),
    "map-layer-sets": document({
      owner: "src/map/layer-set",
      schema: layerSetsDataset,
      referencesOf: () => [],
      idsOf: ({ layerSets }) => layerSets.map((set) => set.layerSetId),
    }),
    "bus-service-notices": document({ owner: "src/bus/schedule-content", schema: busServiceNoticesDataset, referencesOf: serviceNoticesReferences }),
    "skku-rest-days": document({ owner: "src/calendar", schema: skkuRestDaysDataset, referencesOf: () => [] }),
    "bus-lane-corridor": document({ owner: "src/bus/eta/lane", schema: laneCorridorDataset, issuesOf: corridorIssues, referencesOf: () => [] }),
    "jongro-route-attributes": document({
      owner: "src/bus/route-attributes",
      schema: jongroRouteAttributesDataset,
      issuesOf: (attributes) => toRouteAttributesIssues(attributes, JONGRO_ROUTE_IDS),
      referencesOf: () => [],
    }),
    "hssc-route-line": document({ owner: "src/bus/hssc-route-line", schema: hsscRouteLineDataset, issuesOf: toRouteLineIssues, referencesOf: () => [] }),
    "bus-stops": document({
      owner: "src/bus/stops",
      schema: busStopsDataset,
      collections: ["busSchedules", "jongroRoutes", "jongroRoutePaths"],
      issuesOf: busStopsIssues,
      referencesOf: busStopsReferences,
      idsOf: ({ stops, stopAreas = [] }) => [...stops.map((stop) => stop.id), ...stopAreas.map((area) => area.id)],
    }),
    "subway-topology": document({
      owner: "src/subway/topology",
      schema: subwayTopologyDataset,
      reads: ["subway-timetables"],
      issuesOf: topologyIssues,
      referencesOf: () => [],
    }),
    "subway-station-coords": document({
      owner: "src/subway/station-coords",
      schema: subwayStationCoordsDataset,
      issuesOf: (coords) => toStationCoordsIssues(coords, SUBWAY_STATION_IDS),
      referencesOf: () => [],
    }),
    "subway-timetables": parted<Timetable>({
      owner: "src/subway/timetable",
      parts: {
        schema: timetableFile,
        keyOf: toTimetableKey,
        summaryOf: (table) => ({ source: table.source, trainCount: table.trains.length }),
        changesOf: trainChanges,
      },
      issuesOf: timetablesIssues,
      referencesOf: () => [],
    }),
    "journey-routes": document({
      owner: "src/journey",
      schema: journeyRoutesDataset,
      reads: ["subway-timetables"],
      collections: ["buildings", "jongroRoutes", "jongroRoutePaths"],
      recheckTriggers: ["bus-stops"],
      issuesOf: journeyRoutesIssues,
      referencesOf: (data) => journeyRoutesReferences(data).filter((ref) => toPoleArsId(ref.id) === null && SLUG_LETTER_PATTERN.test(ref.id)),
    }),
  },
});

export type DatasetName = keyof (typeof CATALOG)["datasets"];
