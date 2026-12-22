const { buildDocuments, parseTimetableFile, splitExpired, stopTimesMismatches } = require("../campus-schedule-file");
const { checkCatalogShape } = require("./catalog-shape");

const SHOWN_TRAIN_NUMBERS = 8;
const SHOWN_STOP_TIME_MISMATCHES = 3;

const shellWord = (word) => (/^[\w./@:+-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`);

function timetableIssues({ sequences }, docs) {
  if (docs === null) return [{ path: [], message: "bus_schedules was not read, so the sequences were not checked against the timetables", warning: true }];
  const bySequence = new Map();
  for (const mismatch of stopTimesMismatches(docs, sequences)) {
    const key = `${mismatch.serviceId}\u0000${mismatch.routeType}`;
    bySequence.set(key, [...(bySequence.get(key) ?? []), mismatch]);
  }
  return [...bySequence.values()].map((mismatches) => {
    const { serviceId, routeType } = mismatches[0];
    const count = mismatches.length === 1 ? "1 timetable entry does not" : `${mismatches.length} timetable entries do not`;
    const shown = mismatches.slice(0, SHOWN_STOP_TIME_MISMATCHES).map((mismatch) => mismatch.message);
    const more = mismatches.length > SHOWN_STOP_TIME_MISMATCHES ? [`and ${mismatches.length - SHOWN_STOP_TIME_MISMATCHES} more`] : [];
    return { path: ["sequences", serviceId, routeType], message: `${count} fit this sequence: ${[...shown, ...more].join("; ")}` };
  });
}

function trainChanges(stored, pushed) {
  const rowsOf = (table) => table.trains.map((train) => ({ trainNo: train.trainNo, row: JSON.stringify(train) }));
  const [before, after] = [rowsOf(stored), rowsOf(pushed)];
  const missingFrom = (rows) => (each) => !rows.some((other) => other.row === each.row);
  const [added, removed] = [after.filter(missingFrom(before)), before.filter(missingFrom(after))];
  if (added.length === 0 && removed.length === 0) return ["trains unchanged"];
  const numbers = (rows) => rows.slice(0, SHOWN_TRAIN_NUMBERS).map((each) => each.trainNo).join(", ") + (rows.length > SHOWN_TRAIN_NUMBERS ? ", ..." : "");
  const named = [added.length > 0 && `added ${numbers(added)}`, removed.length > 0 && `removed ${numbers(removed)}`].filter(Boolean);
  return [`trains +${added.length} -${removed.length} (${named.join("; ")})`];
}

function codeHeldSource(owner, ids) {
  const known = new Set(ids);
  return { owner, has: (id) => known.has(id), ids: () => [...ids] };
}

function registryOf(storedOf, { toMiniAppRegistry, parseMiniAppTarget, isSingleEmoji, webOrigin }) {
  const stored = storedOf("miniapps");
  if (stored !== null) return toMiniAppRegistry(stored, 0, webOrigin);
  return {
    isRegistered: () => true,
    isKnownMiniAppTarget: (value) => parseMiniAppTarget(value) !== null,
    parseTarget: parseMiniAppTarget,
    isSingleEmoji,
  };
}

function loadCatalog(load) {
  const { homeLayoutFile } = load("ui/home/ui-home.schema");
  const { homeLayoutReferences, toHomeLayoutIssues } = load("ui/home/ui-home.rules");
  const { campusBannersFile } = load("ui/campus/ui-campus.schema");
  const { campusBannerReferences, toCampusBannerIssues } = load("ui/campus/ui-campus.rules");
  const { transitLayoutFile } = load("ui/transit/ui-transit.schema");
  const { toTransitLayoutIssues, transitLayoutReferences } = load("ui/transit/ui-transit.rules");
  const { layerSetsDataset } = load("map/layer-set/map-layer-set.schema");
  const { busServiceNoticesDataset } = load("bus/schedule-content/bus-schedule-content.schema");
  const { serviceNoticesReferences } = load("bus/schedule-content/bus-schedule-content.rules");
  const { laneCorridorDataset } = load("bus/eta/lane/bus-eta-lane.schema");
  const { corridorIssues } = load("bus/eta/lane/bus-eta-lane.rules");
  const { jongroRouteAttributesDataset } = load("bus/route-attributes/bus-route-attributes.schema");
  const { hsscRouteLineDataset } = load("bus/hssc-route-line/bus-hssc-route-line.schema");
  const { toRouteLineIssues } = load("bus/hssc-route-line/bus-hssc-route-line.rules");
  const { skkuRestDaysDataset } = load("calendar/calendar.schema");
  const { toRouteAttributesIssues } = load("bus/route-attributes/bus-route-attributes.rules");
  const { busStopsDataset } = load("bus/stops/bus-stops.schema");
  const { busStopsReferences, etaOptIns, toBusStopsIssues } = load("bus/stops/bus-stops.rules");
  const { toBusStopsSnapshot } = load("bus/stops/bus-stops.mapper");
  const { toRegistryRoute } = load("bus/registry/bus-registry.mapper");
  const { toCanonicalStopId, toPoleArsId, toStopIndex } = load("bus/stop-index/bus-stop-index.rules");
  const { toPoleCoords } = load("bus/stop-index/bus-stop-index.mapper");
  const { LANE_STRATEGIES } = load("bus/eta/lane/bus-eta-lane.constants");
  const { checkedRegistry } = load("miniapps/miniapps.schema");
  const { isSingleEmoji, toRegistryIssues } = load("miniapps/miniapps.rules");
  const { parseMiniAppTarget } = load("shared/miniapp-target.util");
  const { toMiniAppRegistry } = load("miniapps/miniapps.mapper");
  const { gamesFile } = load("games/games.schema");
  const { departureSpotsDataset } = load("taxi-pool/taxi-pool.schema");
  const { appPlatformGatesDataset } = load("app-config/app-config.schema");
  const { gameIdsOf, toGameOriginIssues, toTakenIdIssues } = load("games/games.rules");
  const { GAME_ID_BY_FIRST_PARTY_ORIGIN, MINIAPP_ID_BY_FIRST_PARTY_ORIGIN, WEB_ORIGIN } = load("infra/origins");
  const { WEBVIEW_ORIGIN } = load("shared/webview-origin.constants");
  const { JONGRO_ROUTES, SERVICE_CONFIG, SLUG_LETTER_PATTERN, TOPIS_ROUTES } = load("bus/bus.constants");
  const { toBusGroupIds } = load("bus/config/bus-config.mapper");
  const { SubwayStationsService } = load("subway/stations/subway-stations.service");
  const { SUBWAY_NETWORK, SUBWAY_STATIONS } = load("subway/subway.constants");
  const { toNetworkIssues } = load("subway/subway.rules");
  const { subwayTopologyDataset } = load("subway/topology/subway-topology.schema");
  const { subwayStationCoordsDataset } = load("subway/station-coords/subway-station-coords.schema");
  const { toStationCoordsIssues } = load("subway/station-coords/subway-station-coords.rules");
  const { toRouteIssues, toTopologyIssues } = load("subway/topology/subway-topology.rules");
  const { TIMETABLE_DAY_TYPES } = load("subway/timetable/subway-timetable.constants");
  const { findTimetable, toLineRoutes, toServiceWindowIssues, toTimetableCoverageIssues, toTimetableKey, toTrackedStopIssues } = load("subway/timetable/subway-timetable.rules");
  const { timetableFile } = load("subway/timetable/subway-timetable.schema");
  const { toRideTimetableIssue } = load("subway/timetable/departures/subway-timetable-departures.rules");
  const { toTopisRideIssue } = load("bus/departures/topis/bus-departures-topis.rules");
  const { journeyRoutesDataset } = load("journey/journey.schema");
  const { journeyRoutesReferences, toJourneyRoutesIssues } = load("journey/journey.rules");
  const { toPlaceIssues } = load("journey/places/journey-places.rules");

  const grammar = { parseTarget: parseMiniAppTarget };
  const registryParts = { toMiniAppRegistry, parseMiniAppTarget, isSingleEmoji, webOrigin: WEB_ORIGIN };
  const busGroups = codeHeldSource("src/bus", toBusGroupIds(JONGRO_ROUTES));
  const jongroRoutes = codeHeldSource("src/bus", JONGRO_ROUTES.map((route) => route.id));
  const servedStations = new SubwayStationsService().listStations();
  const subwayStations = codeHeldSource("src/subway", servedStations.map((station) => station.id));
  const campuslessStationIds = servedStations.filter((station) => station.campus === null).map((station) => station.id);
  const servedPlatforms = SUBWAY_STATIONS.flatMap((station) => station.platforms);
  const subwayPlatforms = codeHeldSource("src/subway", servedPlatforms.map((platform) => platform.id));
  const networkIssues = toNetworkIssues(SUBWAY_NETWORK).map((issue) => ({ path: ["SUBWAY_NETWORK", ...issue.path], message: `src/subway/subway.constants.ts: ${issue.message}` }));
  const routesOf = (tables) =>
    Object.fromEntries(
      servedPlatforms.map((platform) => {
        const found = TIMETABLE_DAY_TYPES[platform.timetable.source].map((dayType) => findTimetable(tables, platform, dayType)).filter(Boolean);
        return [platform.id, [...new Map(found.map((table) => [JSON.stringify(toLineRoutes(table)), toLineRoutes(table)])).values()]];
      }),
    );
  const noStoredTimetables = {
    path: ["subway-timetables"],
    message: "no stored subway-timetables this checkout can read, so the routes were not checked: push subway-timetables first",
  };
  const topologyIssues = (topology, { storedOf }) => {
    const issues = [...networkIssues, ...toTopologyIssues(topology, SUBWAY_NETWORK)];
    if (issues.length > 0) return issues;
    const tables = storedOf("subway-timetables");
    return tables === null ? [noStoredTimetables] : toRouteIssues(topology, routesOf(tables));
  };
  const miniAppIdsAt = ({ index }) => index.miniApps.map((entry, position) => ({ id: entry.id, path: ["index", "miniApps", position, "id"] }));
  const storedMiniAppIds = (registry) => (registry === null ? [] : registry.index.miniApps.map((entry) => entry.id));
  const storedGameIds = (games) => (games === null ? [] : games.games.map((game) => game.id));
  const asWarnings = (issues, at = []) => issues.map((issue) => ({ path: [...at, ...issue.path], message: issue.message, warning: true }));
  const timetableRouteWarnings = (tables, topology) =>
    topology === null
      ? asWarnings([{ path: [], message: "no stored subway-topology, so the tables' routes were not checked against it" }], ["subway-topology"])
      : asWarnings(toRouteIssues(topology, routesOf(tables)), ["subway-topology"]);

  const stopAreaResolutionOf = (data, registryDocs, routePathDocs) => {
    const routes = TOPIS_ROUTES.flatMap((route) => registryDocs.filter((doc) => doc._id === route.id).map((doc) => toRegistryRoute(route, doc)));
    const index = toStopIndex(toBusStopsSnapshot({ revision: 0, data: JSON.parse(JSON.stringify(data)) }), routes);
    const catalogStops = new Map(data.stops.map((stop) => [stop.id, stop]));
    const stopIdOf = (memberId) => {
      const stopId = toCanonicalStopId(index, memberId);
      return stopId !== undefined && (catalogStops.has(stopId) || index.stopById.has(stopId)) ? stopId : null;
    };
    const coordsOf = (stopId) => catalogStops.get(stopId)?.coords ?? toPoleCoords(index.stopById.get(stopId)?.poles ?? [], routePathDocs);
    const stopOf = (memberId) => index.stopById.get(toCanonicalStopId(index, memberId) ?? "") ?? null;
    return { stopIdOf, coordsOf, stopOf };
  };
  const stopAreasUnread = {
    path: ["stopAreas"],
    message: "jongro_routes or jongro_route_paths was not read, so the stop areas' members were not checked",
    warning: true,
  };
  const busStopsIssues = (data, { collectionOf }) => {
    const [registryDocs, routePathDocs] = [collectionOf("jongroRoutes"), collectionOf("jongroRoutePaths")];
    const isUnread = registryDocs === null || routePathDocs === null;
    const stopAreaResolution = isUnread ? undefined : stopAreaResolutionOf(data, registryDocs, routePathDocs);
    const context = { knownServiceIds: new Set(Object.keys(SERVICE_CONFIG)), optIns: etaOptIns(SERVICE_CONFIG), stationIds: new Set(subwayStations.ids()), laneStrategies: LANE_STRATEGIES };
    const unread = isUnread && (data.stopAreas ?? []).length > 0 ? [stopAreasUnread] : [];
    return [...toBusStopsIssues(data, { ...context, stopAreaResolution }), ...timetableIssues(data, collectionOf("busSchedules")), ...unread];
  };

  const journeyCatalogOf = (storedOf, collectionOf) => {
    const busStops = storedOf("bus-stops");
    const [registryDocs, routePathDocs, buildings] = [collectionOf("jongroRoutes"), collectionOf("jongroRoutePaths"), collectionOf("buildings")];
    const resolution = busStops && registryDocs && routePathDocs ? stopAreaResolutionOf(busStops, registryDocs, routePathDocs) : null;
    const localCoords = new Map((busStops?.stops ?? []).map((stop) => [stop.id, stop.coords ?? null]));
    const stopCoordsOf = (id) => {
      if (resolution === null) return localCoords.has(id) ? localCoords.get(id) : undefined;
      const stopId = resolution.stopIdOf(id);
      return stopId === null ? undefined : resolution.coordsOf(stopId);
    };
    const stationCoords = storedOf("subway-station-coords");
    const timetables = storedOf("subway-timetables");
    const toLatLng = (location) => (Array.isArray(location?.coordinates) ? { lat: location.coordinates[1], lng: location.coordinates[0] } : null);
    return {
      stopCoordsOf: busStops && stopCoordsOf,
      sequencesByService: busStops && busStops.sequences,
      buildingCoords: buildings && new Map(buildings.map((doc) => [String(doc._id), toLatLng(doc.location)])),
      stationCoords: new Map(subwayStations.ids().map((id) => [id, stationCoords?.stations[id] ?? null])),
      platformIdsByStation: new Map(SUBWAY_STATIONS.map((station) => [station.id, new Set(station.platforms.map((platform) => platform.id))])),
      subwayRideIssueOf: timetables && ((ride) => toRideTimetableIssue(timetables, ride)),
      topisRideIssueOf: resolution && ((ride) => toTopisRideIssue(resolution.stopOf, ride)),
    };
  };

  return checkCatalogShape({
    collections: {
      buildings: {
        database: "MONGO_BUILDING_DB_NAME",
        name: "buildings",
        projection: { _id: 1, location: 1 },
        keyOf: (doc) => String(doc._id),
      },
      busSchedules: {
        database: "MONGO_DB_NAME_BUS_CAMPUS",
        name: "bus_schedules",
        projection: { _id: 0, serviceId: 1, patternId: 1, effectiveUntil: 1, "entries.time": 1, "entries.routeType": 1, "entries.stopTimes": 1 },
        keyOf: (doc) => `${doc.serviceId}/${doc.patternId}`,
        fromFile: (raw) => buildDocuments(parseTimetableFile(raw)),
        splitExpired: (docs, now) => splitExpired(docs, now, load),
        applyCommand: (file, prod, { create = false } = {}) =>
          `npm run schedule -- --file ${shellWord(file)}${create ? " --create" : ""}${prod ? " --prod" : ""}`,
      },
      jongroRoutes: {
        database: "MONGO_DB_NAME_BUS_CAMPUS",
        name: "jongro_routes",
        projection: { stations: 1, turnaroundTopisId: 1, stationsVersion: 1 },
        keyOf: (doc) => doc._id,
      },
      jongroRoutePaths: {
        database: "MONGO_DB_NAME_BUS_CAMPUS",
        name: "jongro_route_paths",
        projection: { "stations.topisId": 1, "stations.lat": 1, "stations.lng": 1 },
        keyOf: (doc) => doc._id,
      },
    },
    sources: {
      busGroups,
      subwayStations,
      busServices: codeHeldSource("src/bus", Object.keys(SERVICE_CONFIG)),
      jongroRoutes,
      subwayPlatforms,
    },
    datasets: {
      miniapps: {
        owner: "src/miniapps",
        schema: checkedRegistry,
        issuesOf: (registry, { storedOf }) => [
          ...toRegistryIssues(registry, { owners: MINIAPP_ID_BY_FIRST_PARTY_ORIGIN, webviewOrigin: WEBVIEW_ORIGIN }),
          ...toTakenIdIssues(miniAppIdsAt(registry), storedGameIds(storedOf("games")), "games"),
        ],
        referencesOf: () => [],
        idsOf: ({ index }) => index.miniApps.map((entry) => entry.id),
      },
      games: {
        owner: "src/games",
        schema: gamesFile,
        issuesOf: (games, { storedOf }) => [
          ...toTakenIdIssues(gameIdsOf(games), storedMiniAppIds(storedOf("miniapps")), "miniapps"),
          ...toGameOriginIssues(games, GAME_ID_BY_FIRST_PARTY_ORIGIN),
        ],
        referencesOf: () => [],
        idsOf: ({ games }) => games.map((game) => game.id),
      },
      "taxi-pool-departure-spots": {
        owner: "src/taxi-pool",
        schema: departureSpotsDataset,
        referencesOf: () => [],
      },
      "app-platform-gates": {
        owner: "src/app-config",
        schema: appPlatformGatesDataset,
        referencesOf: () => [],
      },
      "home-layout": {
        owner: "src/ui/home",
        schema: homeLayoutFile,
        issuesOf: (layout, { storedOf }) => toHomeLayoutIssues(layout, registryOf(storedOf, registryParts)),
        referencesOf: (layout) => homeLayoutReferences(layout, grammar),
      },
      "campus-banners": {
        owner: "src/ui/campus",
        schema: campusBannersFile,
        issuesOf: (banners, { storedOf }) => toCampusBannerIssues(banners, registryOf(storedOf, registryParts)),
        referencesOf: (banners) => campusBannerReferences(banners, grammar),
      },
      "transit-layout": {
        owner: "src/ui/transit",
        schema: transitLayoutFile,
        issuesOf: (layout, { storedOf }) =>
          toTransitLayoutIssues(layout, { busGroupIds: busGroups.ids(), stationIds: subwayStations.ids(), campuslessStationIds, registry: registryOf(storedOf, registryParts) }),
        referencesOf: (layout) => transitLayoutReferences(layout, grammar),
      },
      "map-layer-sets": {
        owner: "src/map/layer-set",
        schema: layerSetsDataset,
        referencesOf: () => [],
        idsOf: ({ layerSets }) => layerSets.map((set) => set.layerSetId),
      },
      "bus-service-notices": {
        owner: "src/bus/schedule-content",
        schema: busServiceNoticesDataset,
        referencesOf: serviceNoticesReferences,
      },
      "skku-rest-days": {
        owner: "src/calendar",
        schema: skkuRestDaysDataset,
        referencesOf: () => [],
      },
      "bus-lane-corridor": {
        owner: "src/bus/eta/lane",
        schema: laneCorridorDataset,
        issuesOf: corridorIssues,
        referencesOf: () => [],
      },
      "jongro-route-attributes": {
        owner: "src/bus/route-attributes",
        schema: jongroRouteAttributesDataset,
        issuesOf: (attributes) => toRouteAttributesIssues(attributes, jongroRoutes.ids()),
        referencesOf: () => [],
      },
      "hssc-route-line": {
        owner: "src/bus/hssc-route-line",
        schema: hsscRouteLineDataset,
        issuesOf: toRouteLineIssues,
        referencesOf: () => [],
      },
      "bus-stops": {
        owner: "src/bus/stops",
        schema: busStopsDataset,
        collections: ["busSchedules", "jongroRoutes", "jongroRoutePaths"],
        issuesOf: busStopsIssues,
        referencesOf: busStopsReferences,
        idsOf: ({ stops, stopAreas = [] }) => [...stops.map((stop) => stop.id), ...stopAreas.map((area) => area.id)],
      },
      "subway-topology": {
        owner: "src/subway/topology",
        schema: subwayTopologyDataset,
        reads: ["subway-timetables"],
        issuesOf: topologyIssues,
        referencesOf: () => [],
      },
      "subway-station-coords": {
        owner: "src/subway/station-coords",
        schema: subwayStationCoordsDataset,
        issuesOf: (coords) => toStationCoordsIssues(coords, subwayStations.ids()),
        referencesOf: () => [],
      },
      "subway-timetables": {
        owner: "src/subway/timetable",
        parts: {
          schema: timetableFile,
          keyOf: toTimetableKey,
          summaryOf: (table) => ({ source: table.source, trainCount: table.trains.length }),
          changesOf: trainChanges,
        },
        issuesOf: (tables, { storedOf }) => [
          ...toTimetableCoverageIssues(tables, servedPlatforms),
          ...toServiceWindowIssues(tables, servedPlatforms),
          ...timetableRouteWarnings(tables, storedOf("subway-topology")),
          ...asWarnings(toTrackedStopIssues(tables, servedPlatforms)),
        ],
        referencesOf: () => [],
      },
      "journey-routes": {
        owner: "src/journey",
        schema: journeyRoutesDataset,
        reads: ["subway-timetables"],
        collections: ["buildings", "jongroRoutes", "jongroRoutePaths"],
        recheckTriggers: ["bus-stops"],
        issuesOf: (data, { storedOf, collectionOf }) => {
          const journeyCatalog = journeyCatalogOf(storedOf, collectionOf);
          return [...toJourneyRoutesIssues(data, journeyCatalog), ...toPlaceIssues(data, journeyCatalog)];
        },
        referencesOf: (data) => journeyRoutesReferences(data).filter((ref) => toPoleArsId(ref.id) === null && SLUG_LETTER_PATTERN.test(ref.id)),
      },
    },
  });
}

module.exports = { loadCatalog };
