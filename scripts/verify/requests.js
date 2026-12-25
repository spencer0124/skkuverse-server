// Every GET route of the server is here: with what `npm run verify` asks it for, or in LEFT_OUT with why not.
// `found(route)` is what an earlier route of this list answered in Korean before the change, so ids come from the
// copied data. `follow(pages)` makes more paths from what the route's own paths answered, such as a next page.

const LEFT_OUT = {
  health: "answers how long this process has been running",
  "health/ready": "answers how long this process has been running",
  "internal/subway/accuracy": "reads the arrival history, which the data copy leaves out",
  "notices/proxy/attachment": "streams a file from the source site, which the copy does not hold",
};

// A query parameter no request sends, as "route?name", with why.
const LEFT_OUT_PARAMS = {};

const CAMPUSES = ["hssc", "nsc"];
const SEARCH_TERMS = ["a", "1"];
const DAY_MS = 24 * 60 * 60 * 1000;

const addDays = (date, days) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
const withQuery = (path, query) => `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams(query)}`;

// The first answer that holds what `queries` needs, asked again with each of them.
const after = (holds, queries) => (pages) => {
  const page = pages.find(({ data }) => holds(data));
  return page === undefined ? [] : queries(page.data).map((query) => withQuery(page.path, query));
};
const nextPage = after((data) => data.nextCursor, (data) => [{ cursor: data.nextCursor }]);
const narrowerList = after((data) => data.notices?.length > 0, (data) => [{ limit: 5 }, { q: data.notices[0].title.trim().split(/\s+/)[0] }]);

const distinct = (values) => [...new Set(values.filter((value) => value !== undefined && value !== null))];
const endpointPath = (endpoint) => endpoint.replace(/^\//, "");

function sample(values, count) {
  if (values.length <= count) return values;
  return Array.from({ length: count }, (_, i) => values[Math.floor((i * values.length) / count)]);
}

const collect = (found, route, pick) => distinct(found(route).flatMap(pick));
const screensOf = (found) => found("bus/config/:groupId").map((group) => group.screen);
const serviceIds = (found) => distinct(screensOf(found).flatMap((screen) => (screen.services ?? []).map((service) => service.serviceId)));

const noticesListed = (found) =>
  [...found("v2/notices"), ...found("v2/notices/source/:sourceId")].flatMap((page) => page.notices.map((n) => `v2/notices/${n.sourceId}/${n.articleNo}`));

function sourceIds(found) {
  const tabs = found("notices/tabs").flatMap((data) => data.tabs);
  return distinct(tabs.flatMap((tab) => [tab.fixed?.sourceId, ...(tab.picker?.sources ?? []).map((source) => source.id)]));
}

function defaultSourceIds(found) {
  const tabs = found("notices/tabs").flatMap((data) => data.tabs);
  return distinct(tabs.flatMap((tab) => [tab.fixed?.sourceId, ...(tab.picker?.defaultIds ?? [])]));
}

const buildingPaths = () => ["building/list", ...CAMPUSES.map((campus) => `building/list?campus=${campus}`)];

function commonestKind(facilities) {
  const counts = new Map();
  for (const { label } of facilities) counts.set(label.ko, (counts.get(label.ko) ?? 0) + 1);
  const [label, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return { label, count };
}

// Inside one building, for the kind of facility it has most of, so that there are hits to put in order.
function inBuildingPaths(found) {
  const buildings = found("building/:skkuId")
    .map(({ building, facilities }) => ({ id: building._id, ...commonestKind(facilities) }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);
  const kinds = buildings.map(({ id, label }) => `building/search?skkuId=${id}&q=${encodeURIComponent(label)}`);
  return [...kinds, ...buildings.slice(0, 1).map(({ id }) => `building/search?skkuId=${id}&q=1`)];
}

function searchPaths(found) {
  const names = collect(found, "building/list", (data) => data.buildings.map((building) => building.name.ko));
  const terms = [...SEARCH_TERMS, ...sample(names, 6)];
  return distinct([
    ...terms.map((term) => `building/search?q=${encodeURIComponent(term)}`),
    ...CAMPUSES.map((campus) => `building/search?campus=${campus}&q=1`),
    ...inBuildingPaths(found),
  ]);
}

function multiSourcePaths(found) {
  const ids = defaultSourceIds(found).join(",");
  return [`v2/notices?sourceIds=${ids}`, `v2/notices?sourceIds=${ids}&limit=5`, `v2/notices?sourceIds=${ids}&q=${encodeURIComponent("장학")}`];
}

function sharePaths(found) {
  const codes = collect(found, "v2/notices/:sourceId/:articleNo", (notice) => notice.shareUrl.split("/").pop());
  return codes.map((code) => `v2/notices/share/${code}`);
}

function detailPaths(found) {
  const placed = found("v2/notices/places")
    .flatMap((window) => window.buildings.flatMap((building) => building.items.map((item) => item.notice)))
    .map((n) => `v2/notices/${n.sourceId}/${n.articleNo}`);
  return distinct([...sample(distinct(noticesListed(found)), 30), ...sample(distinct(placed), 10)]);
}

// A calendar exists only for a schedule item whose start and end are not open-ended.
const isExportable = ({ start, end }) => start?.latest === undefined && end?.latest === undefined;

function calendarPaths(found) {
  const exportable = found("v2/notices/:sourceId/:articleNo").filter((notice) => notice.schedule?.some(isExportable));
  return sample(distinct(exportable.map((n) => `v2/notices/${n.sourceId}/${n.articleNo}/schedule.ics`)), 10);
}

const byId = (route, listRoute, pick) => ({ route, paths: (found) => collect(found, listRoute, pick).map((id) => route.replace(/:\w+/, id)) });

const REQUESTS = [
  { route: "app/config" },
  { route: "games" },
  byId("games/:id", "games", (data) => data.games.map((game) => game.id)),
  { route: "building/list", paths: buildingPaths },
  { route: "building/:skkuId", paths: (found) => sample(collect(found, "building/list", (data) => data.buildings.map((b) => b._id)), 60).map((id) => `building/${id}`) },
  { route: "building/search", paths: searchPaths },
  { route: "taxi-pool/places" },
  { route: "subway/stations" },
  byId("subway/stations/:stationId/arrivals", "subway/stations", (data) => data.stations.map((station) => station.id)),
  { route: "meals/cafeterias", paths: () => CAMPUSES.map((campus) => `meals/cafeterias?campus=${campus}`) },
  { route: "meals", paths: () => CAMPUSES.map((campus) => `meals?campus=${campus}`), follow: after((data) => data.date, (data) => [{ date: addDays(data.date, -1) }]) },
  { route: "bus/stops" },
  byId("bus/stops/:stopId/arrivals", "bus/stops", (data) => data.stops.map((stop) => stop.id)),
  { route: "bus/config" },
  byId("bus/config/:groupId", "bus/config", (data) => data.groups.map((group) => group.id)),
  { route: "bus/live/:groupId", paths: (found) => distinct(screensOf(found).map((s) => s.liveEndpoint)).map(endpointPath) },
  { route: "bus/realtime/data/:groupId", paths: (found) => distinct(screensOf(found).map((s) => s.dataEndpoint)).map(endpointPath) },
  { route: "bus/schedule/data/:serviceId/smart", paths: (found) => serviceIds(found).map((id) => `bus/schedule/data/${id}/smart`) },
  {
    route: "bus/schedule/data/:serviceId/week",
    paths: (found) => serviceIds(found).map((id) => `bus/schedule/data/${id}/week`),
    follow: after((data) => data.from, (data) => [{ from: addDays(data.from, 7) }]),
  },
  { route: "journey/routes" },
  { route: "ui/home" },
  { route: "ui/home/campus" },
  { route: "ui/home/scroll" },
  { route: "ui/home/transit" },
  { route: "ui/home/transitlist" },
  { route: "map/config" },
  { route: "map/overlays/campus" },
  { route: "map/overlays/event" },
  { route: "map/overlays/event/details" },
  { route: "map/overlays/transit" },
  { route: "miniapps" },
  byId("miniapps/:id", "miniapps", (data) => data.miniApps.map((app) => app.id)),
  byId("miniapps/:id/notifications", "miniapps", (data) => data.miniApps.map((app) => app.id)),
  byId("miniapps/:id/notifications/history", "miniapps", (data) => data.miniApps.map((app) => app.id)),
  { route: "notices/tabs" },
  { route: "v2/notices", paths: multiSourcePaths, follow: nextPage },
  {
    route: "v2/notices/source/:sourceId",
    paths: (found) => sample(sourceIds(found), 20).map((id) => `v2/notices/source/${id}`),
    follow: (pages) => [...narrowerList(pages), ...nextPage(pages)],
  },
  { route: "v2/notices/places", follow: after((data) => data.from, (data) => [{ from: data.from, to: data.from }]) },
  { route: "v2/notices/:sourceId/:articleNo", paths: detailPaths },
  { route: "v2/notices/:sourceId/:articleNo/public", paths: (found) => sample(distinct(noticesListed(found)), 15).map((path) => `${path}/public`) },
  { route: "v2/notices/share/:code", paths: (found) => sample(sharePaths(found), 10) },
  { route: "v2/notices/:sourceId/:articleNo/schedule.ics", paths: calendarPaths },
];

const pathsOf = (request, found) => (request.paths === undefined ? [request.route] : request.paths(found));

module.exports = { LEFT_OUT, LEFT_OUT_PARAMS, REQUESTS, pathsOf };
