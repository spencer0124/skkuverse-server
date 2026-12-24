import { toServedStation } from "../../src/subway/stations/subway-stations.rules";
import { SUBWAY_NETWORK, SUBWAY_STATIONS } from "../../src/subway/subway.constants";
import { toNetworkIssues, toSubwayLine } from "../../src/subway/subway.rules";
import type { SubwayTopologyData } from "../../src/subway/topology/subway-topology.types";
import { toRouteIssues, toTopologyIssues } from "../../src/subway/topology/subway-topology.rules";
import { TIMETABLE_DAY_TYPES } from "../../src/subway/timetable/subway-timetable.constants";
import {
  findTimetable,
  toLineRoutes,
  toServiceWindowIssues,
  toTimetableCoverageIssues,
  toTrackedStopIssues,
} from "../../src/subway/timetable/subway-timetable.rules";
import type { LineRoutes, Timetable } from "../../src/subway/timetable/subway-timetable.types";
import type { CheckContext, Issue, IssuePath } from "./catalog-types";

const SHOWN_TRAIN_NUMBERS = 8;

const servedStations = SUBWAY_STATIONS.map((station) => toServedStation(station, toSubwayLine));
const servedPlatforms = SUBWAY_STATIONS.flatMap((station) => station.platforms);

export const SUBWAY_STATION_IDS: readonly string[] = servedStations.map((station) => station.id);
export const CAMPUSLESS_STATION_IDS: readonly string[] = servedStations.filter((station) => station.campus === null).map((station) => station.id);
export const SUBWAY_PLATFORM_IDS: readonly string[] = servedPlatforms.map((platform) => platform.id);
export const PLATFORM_IDS_BY_STATION: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  SUBWAY_STATIONS.map((station) => [station.id, new Set(station.platforms.map((platform) => platform.id))]),
);

const NO_STORED_TIMETABLES: Issue = {
  path: ["subway-timetables"],
  message: "no stored subway-timetables this checkout can read, so the routes were not checked: store subway-timetables first",
};

const networkIssues = (): Issue[] =>
  toNetworkIssues(SUBWAY_NETWORK).map((issue) => ({ path: ["SUBWAY_NETWORK", ...issue.path], message: `src/subway/subway.constants.ts: ${issue.message}` }));

function routesOf(tables: readonly Timetable[]): Record<string, LineRoutes[]> {
  return Object.fromEntries(
    servedPlatforms.map((platform) => {
      const found = TIMETABLE_DAY_TYPES[platform.timetable.source].map((dayType) => findTimetable(tables, platform, dayType)).filter((table) => table !== null);
      return [platform.id, [...new Map(found.map((table) => [JSON.stringify(toLineRoutes(table)), toLineRoutes(table)])).values()]];
    }),
  );
}

export function topologyIssues(topology: SubwayTopologyData, { storedOf }: CheckContext): Issue[] {
  const issues = [...networkIssues(), ...toTopologyIssues(topology, SUBWAY_NETWORK)];
  if (issues.length > 0) return issues;
  const tables = storedOf("subway-timetables");
  return tables === null ? [NO_STORED_TIMETABLES] : toRouteIssues(topology, routesOf(tables));
}

const asWarnings = (issues: readonly Issue[], at: IssuePath = []): Issue[] =>
  issues.map((issue) => ({ path: [...at, ...issue.path], message: issue.message, warning: true }));

function timetableRouteWarnings(tables: readonly Timetable[], topology: SubwayTopologyData | null): Issue[] {
  return topology === null
    ? asWarnings([{ path: [], message: "no stored subway-topology, so the tables' routes were not checked against it" }], ["subway-topology"])
    : asWarnings(toRouteIssues(topology, routesOf(tables)), ["subway-topology"]);
}

export function timetablesIssues(tables: Timetable[], { storedOf }: CheckContext): Issue[] {
  return [
    ...toTimetableCoverageIssues(tables, servedPlatforms),
    ...toServiceWindowIssues(tables, servedPlatforms),
    ...timetableRouteWarnings(tables, storedOf("subway-topology")),
    ...asWarnings(toTrackedStopIssues(tables, servedPlatforms)),
  ];
}

export function trainChanges(stored: Timetable, pushed: Timetable): string[] {
  const rowsOf = (table: Timetable) => table.trains.map((train) => ({ trainNo: train.trainNo, row: JSON.stringify(train) }));
  type Row = ReturnType<typeof rowsOf>[number];
  const [before, after] = [rowsOf(stored), rowsOf(pushed)];
  const missingFrom = (rows: Row[]) => (each: Row) => !rows.some((other) => other.row === each.row);
  const [added, removed] = [after.filter(missingFrom(before)), before.filter(missingFrom(after))];
  if (added.length === 0 && removed.length === 0) return ["trains unchanged"];
  const numbers = (rows: Row[]): string =>
    rows
      .slice(0, SHOWN_TRAIN_NUMBERS)
      .map((each) => each.trainNo)
      .join(", ") + (rows.length > SHOWN_TRAIN_NUMBERS ? ", ..." : "");
  const named = [added.length > 0 && `added ${numbers(added)}`, removed.length > 0 && `removed ${numbers(removed)}`].filter(Boolean);
  return [`trains +${added.length} -${removed.length} (${named.join("; ")})`];
}
