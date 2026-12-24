import type { JongroRouteDocument } from "../../src/bus/registry/bus-registry.document";
import type { Problem, World } from "./kind";

const ROUTES = { database: "MONGO_DB_NAME_BUS_CAMPUS", collection: "jongro_routes" } as const;

type StationId = "arsId" | "topisId";

async function stationIds(key: StationId, world: World, routeId?: string): Promise<Set<string>> {
  const routes = await world.documents<JongroRouteDocument>(ROUTES, routeId === undefined ? {} : { _id: routeId });
  return new Set(routes.flatMap(({ stations = [] }) => stations.map((station) => station[key])));
}

export async function unservedIds(ids: ReadonlyArray<{ id: string; path: Problem["path"] }>, key: StationId, world: World, routeId?: string): Promise<Problem[]> {
  if (ids.length === 0) return [];
  const known = await stationIds(key, world, routeId);
  const where = routeId === undefined ? "no city bus route we show" : `${routeId} does not`;
  return ids.filter(({ id }) => !known.has(id)).map(({ id, path }) => ({ path, message: `${where} ${routeId === undefined ? "stops" : "stop"} at ${id} now, so this shows nothing; look the number up with \`list jongro-stop-list\` and \`edit\`` }));
}
