import type { JongroRouteDocument } from "../../src/bus/registry/bus-registry.document";
import type { Problem, World } from "./kind";

const ROUTES = { database: "MONGO_DB_NAME_BUS_CAMPUS", collection: "jongro_routes" } as const;

type StationId = "arsId" | "topisId";

export interface ClaimedPole {
  topisId: string;
  field: "arsIds" | "topisIds";
  /** The number the stop claims it by. */
  id: string;
  path: Problem["path"];
}

/** The poles that a stop's numbers stand for, by TOPIS id: a pole has two numbers, and a stop may claim it by either. */
export async function claimedPoles(world: World): Promise<(stop: { arsIds?: readonly string[]; topisIds?: readonly string[] }) => ClaimedPole[]> {
  const routes = await world.documents<JongroRouteDocument>(ROUTES, {});
  const topisIdsByArsId = new Map<string, Set<string>>();
  for (const { arsId, topisId } of routes.flatMap(({ stations = [] }) => stations)) topisIdsByArsId.set(arsId, (topisIdsByArsId.get(arsId) ?? new Set()).add(topisId));
  return ({ arsIds = [], topisIds = [] }) => [
    ...arsIds.flatMap((id, i) => [...(topisIdsByArsId.get(id) ?? [])].map((topisId): ClaimedPole => ({ topisId, field: "arsIds", id, path: ["arsIds", i] }))),
    ...topisIds.map((id, i): ClaimedPole => ({ topisId: id, field: "topisIds", id, path: ["topisIds", i] })),
  ];
}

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
