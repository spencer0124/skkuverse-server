import { z } from "zod";
import { TOPIS_ROUTES } from "../../src/bus/bus.constants";
import { MAX_CHANGED_SHARE_TO_APPLY } from "../../src/bus/registry/bus-registry.constants";
import type { JongroRouteDocument } from "../../src/bus/registry/bus-registry.document";
import { toRegistryStations } from "../../src/bus/registry/bus-registry.mapper";
import { toChangedShare, toStationDiff, toStationsVersion, toTurnaroundTopisId } from "../../src/bus/registry/bus-registry.rules";
import type { StationAt } from "../../src/bus/registry/bus-registry.types";
import { jongroRouteDocument } from "../../src/bus/registry/bus-registry.schema";
import { TOPIS_STATION_ID_PATTERN } from "../../src/bus/stops/bus-stops.constants";
import { refuse } from "../output/answer";
import { collectionKind, type Problem, type World } from "./kind";
import { markedTurnaroundOf, type StopList, topisStopsOf } from "./topis-stop-list";

const topisId = z.string().regex(TOPIS_STATION_ID_PATTERN, "must be a nine-digit TOPIS station id");

const stopListFields = z.strictObject({
  turnaroundTopisId: topisId.describe("The stop where the bus turns back, by its topisId below; the running buses name it"),
  stations: z
    .array(
      z.strictObject({
        topisId: topisId.describe("The stop's nine-digit id in TOPIS"),
        arsId: z.string().describe("The five-digit number on the pole; 0 where TOPIS gives none"),
        stationName: z.string().min(1).describe("Its Korean name as TOPIS writes it; (미정차) at the end marks one the bus passes without stopping"),
      }),
    )
    .min(2)
    .describe("Every stop in driving order, exactly as TOPIS lists them now: a live bus is drawn at its place in this list"),
  serviceHours: z
    .array(z.strictObject({ sequence: z.int().describe("The place in the list, from 1"), firstTm: z.string().describe("Time of the first bus"), lastTm: z.string().describe("Time of the last bus") }))
    .optional()
    .describe("The first and last bus at each place of the list; the server writes it by itself, so leave it as it is"),
});

const FOLLOWED_PERCENT = Math.round(MAX_CHANGED_SHARE_TO_APPLY * 100);

const versionOf = ({ stations, turnaroundTopisId }: StopList): string => toStationsVersion(stations, turnaroundTopisId);

const isOnList = ({ stations }: Pick<StopList, "stations">, id: string): boolean => stations.some((station) => station.topisId === id);

const nameOf = ({ stations }: StopList, id: string): string => stations.find((station) => station.topisId === id)?.stationName ?? id;

async function listedNow(name: string, stored: StopList | null, world: World): Promise<StopList | null> {
  const { stations, serviceHours, turnaroundTopisId } = await topisStopsOf(name, world);
  if (stations.length === 0) return null;
  const known = turnaroundTopisId ?? stored?.turnaroundTopisId ?? null;
  const turnaround = known !== null && isOnList({ stations }, known) ? known : await markedTurnaroundOf(name, world);
  return { turnaroundTopisId: turnaround ?? "", stations, ...(serviceHours.length > 0 && { serviceHours }) };
}

async function notWhatTopisLists(name: string, file: StopList, world: World): Promise<Problem[]> {
  const { stations, turnaroundTopisId } = await topisStopsOf(name, world);
  if (stations.length === 0) return [{ path: ["stations"], message: "TOPIS lists no stop for this route now, so nothing confirms the file; try again while buses run" }];
  const turnaround = toTurnaroundTopisId([turnaroundTopisId ?? undefined], file.turnaroundTopisId);
  if (toStationsVersion(stations, "") !== toStationsVersion(file.stations, "")) return [{ path: ["stations"], message: "TOPIS lists other stops than the file, and the live buses follow its list: run `edit` again, and leave the stops as it writes them" }];
  return turnaround === file.turnaroundTopisId ? [] : [{ path: ["turnaroundTopisId"], message: `the buses running now turn at ${nameOf(file, turnaround)} (${turnaround})` }];
}

const percentText = (before: StopList, after: StopList): { percent: number; isHeld: boolean } => {
  const share = toChangedShare(before.stations, after.stations);
  return { percent: Math.round(share * 100), isHeld: share > MAX_CHANGED_SHARE_TO_APPLY };
};

function summarize(before: StopList, after: StopList): string[] {
  const { added, removed, moved, renamed } = toStationDiff(before.stations, after.stations);
  const line = (sign: string) => ({ ord, stationName, topisId: id }: StationAt): string => `${sign} stop ${ord}  ${stationName} (${id})`;
  const arsIdBefore = new Map(before.stations.map((station) => [station.topisId, station.arsId]));
  const renumbered = after.stations.filter(({ topisId: id, arsId }) => arsIdBefore.has(id) && arsIdBefore.get(id) !== arsId);
  return [
    ...removed.map(line("-")),
    ...added.map(line("+")),
    ...renamed.map(({ ord, fromName, toName }) => `~ stop ${ord}  ${fromName} -> ${toName}`),
    ...renumbered.map(({ stationName, topisId: id, arsId }) => `~ ${stationName}  number ${arsIdBefore.get(id)} -> ${arsId}`),
    ...(moved.length === 0 ? [] : [`~ ${moved.length} other ${moved.length === 1 ? "stop moves" : "stops move"} along the list`]),
    ...(before.turnaroundTopisId === after.turnaroundTopisId ? [] : [`~ turns at  ${nameOf(before, before.turnaroundTopisId)} -> ${nameOf(after, after.turnaroundTopisId)}`]),
    ...(JSON.stringify(before.serviceHours) === JSON.stringify(after.serviceHours) ? [] : ["~ the first and last buses at the stops"]),
  ];
}

function remarkOf(stored: StopList | null, listed: StopList | null): string {
  if (listed === null) return "TOPIS lists no stop for this route now, so the file holds what is stored";
  if (stored === null) return "the route is not stored, so its screens answer nothing; the file holds the stops TOPIS lists now, ready to store";
  if (versionOf(stored) === versionOf(listed)) return "what is stored is what TOPIS lists now: there is nothing to store";
  const { percent, isHeld } = percentText(stored, listed);
  if (!isHeld) return `the file holds the stops TOPIS lists now, ${percent}% changed: up to ${FOLLOWED_PERCENT}% the server follows by itself within a few minutes, so nothing has to be stored`;
  return `the file already holds the stops TOPIS lists now, ${percent}% changed: over ${FOLLOWED_PERCENT}% the server keeps the old ones and waits for you. Store it as it is if the operator moved the route; leave it if this is another route's list or most stops are gone`;
}

export default collectionKind<StopList, JongroRouteDocument>({
  kind: "jongro-stop-list",
  shows: "The stops a Jongno village bus or the 7800 passes, in order; the server follows TOPIS by itself, so only a held change or a missing route needs you",
  fields: stopListFields,
  documents: {
    database: "MONGO_DB_NAME_BUS_CAMPUS",
    collection: "jongro_routes",
    filter: (name) => (name === undefined ? {} : { _id: name }),
    key: ["_id"],
    nameOf: ({ _id }) => _id,
    schema: jongroRouteDocument,
    toValue: ([route]) => {
      const { turnaroundTopisId, stations, serviceHours } = route as JongroRouteDocument;
      return { turnaroundTopisId, stations: stations.map(({ topisId: id, arsId, stationName }) => ({ topisId: id, arsId, stationName })), ...(serviceHours !== undefined && { serviceHours }) };
    },
    toDocuments: (list, name, now) => [
      {
        _id: name,
        stations: toRegistryStations(list.stations),
        turnaroundTopisId: list.turnaroundTopisId,
        stationsVersion: versionOf(list),
        syncedAt: now,
        ...(list.serviceHours !== undefined && { serviceHours: list.serviceHours }),
      },
    ],
  },
  label: (list) => `${list.stations.length} stops, turns at ${nameOf(list, list.turnaroundTopisId)}`,
  closed: (name) => (TOPIS_ROUTES.some(({ id }) => id === name) ? null : `the server has no route of this id, only ${TOPIS_ROUTES.map(({ id }) => id).join(", ")}; the code that adds a route is deployed first`),
  async draft(stored, name, world) {
    const listed = await listedNow(name, stored, world);
    if (stored !== null) return listed === null || versionOf(stored) === versionOf(listed) ? stored : listed;
    if (listed === null) throw refuse({ things: [`jongro-stop-list/${name}`], why: "TOPIS lists no stop for this route now, so there is nothing to start from; try again while buses run" });
    return listed;
  },
  remarks: async (stored, name, world) => [{ path: [], message: remarkOf(stored, await listedNow(name, stored, world)) }],
  problems: ({ after }) =>
    after === null || isOnList(after, after.turnaroundTopisId) ? [] : [{ path: ["turnaroundTopisId"], message: "is not one of the stops below, so the screen could not tell the two directions apart" }],
  editProblems: ({ name, after }, world) => (after === null || !isOnList(after, after.turnaroundTopisId) ? [] : notWhatTopisLists(name, after, world)),
  warnings(stored, _name, _world, before) {
    if (!before) return [];
    const { percent, isHeld } = percentText(before, stored);
    return isHeld ? [{ path: ["stations"], message: `${percent}% of the stops change, and the server follows TOPIS by itself only up to ${FOLLOWED_PERCENT}%: store it only if the operator really moved the route` }] : [];
  },
  summarize,
  isCopied: true,
  alwaysThere: "the route's live buses are drawn on this list",
});
