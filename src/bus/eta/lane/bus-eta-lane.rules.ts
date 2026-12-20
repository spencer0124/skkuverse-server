import { haversineM } from "../../../shared/distance.util";
import type { LatLng } from "../../../shared/lat-lng.types";
import { projectOntoPolyline } from "../../../shared/polyline.util";
import type { EtaRun } from "../bus-eta.types";
import { LANE_HOURS, MAX_ENTRY_EXIT_OFFSET_M } from "./bus-eta-lane.constants";
import type { CorridorEnds, LaneConfigIssue, LaneCorridor, LaneCorridorData, LaneDirection, LaneHours, LaneStrategies, LegBounds, ProbeRoute, SequenceKey, SequenceStrategy } from "./bus-eta-lane.types";

const MAX_END_MISMATCH_M = 1;

const CAR: SequenceStrategy = { strategy: "car" };
const HOUR_MINUTE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function strategyOf(strategies: LaneStrategies, { serviceId, routeType }: SequenceKey): SequenceStrategy {
  return strategies[serviceId]?.[routeType] ?? CAR;
}

export function strategyIssues(strategies: LaneStrategies, sequences: readonly SequenceKey[]): LaneConfigIssue[] {
  const estimated = new Set(sequences.map((s) => `${s.serviceId} ${s.routeType}`));
  return Object.entries(strategies).flatMap(([serviceId, byRouteType]) =>
    Object.keys(byRouteType)
      .filter((routeType) => !estimated.has(`${serviceId} ${routeType}`))
      .map((routeType) => ({
        path: ["strategies", serviceId, routeType],
        message: `"${serviceId} ${routeType}" is not an estimated sequence; only an estimated one takes a strategy`,
      })),
  );
}

function laneHoursIssues(hours: LaneHours): LaneConfigIssue[] {
  const malformed = Object.entries(hours).filter(([, hour]) => !HOUR_MINUTE.test(hour));
  if (malformed.length > 0) return malformed.map(([key]) => ({ path: ["laneHours", key], message: "must be HH:mm" }));
  return hours.from < hours.to ? [] : [{ path: ["laneHours"], message: `from ${hours.from} must be before to ${hours.to}` }];
}

export function assertLaneStrategies(strategies: LaneStrategies, sequences: readonly SequenceKey[], hours: LaneHours = LANE_HOURS): void {
  const issues = [...strategyIssues(strategies, sequences), ...laneHoursIssues(hours)];
  if (issues.length > 0) throw new Error(`bus-eta-lane.constants.ts: ${issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("; ")}`);
}

function centerlineLengthM(centerline: readonly LatLng[]): number {
  return centerline.reduce((sum, point, i) => (i === 0 ? sum : sum + haversineM(centerline[i - 1] ?? point, point)), 0);
}

function boundaryIssues({ centerline, boundaries }: LaneCorridor): LaneConfigIssue[] {
  const at = (index: number) => ["corridor", "boundaries", index, "alongM"];
  const issues: LaneConfigIssue[] = [];
  const first = boundaries[0];
  if (first && first.alongM !== 0) issues.push({ path: at(0), message: `"${first.name}" must be at 0 m, the centerline's start, not ${first.alongM} m` });
  for (const [index, boundary] of boundaries.entries()) {
    const previous = boundaries[index - 1];
    if (previous && boundary.alongM <= previous.alongM) {
      issues.push({ path: at(index), message: `"${boundary.name}" (${boundary.alongM} m) must lie past "${previous.name}" (${previous.alongM} m)` });
    }
  }
  const lengthM = Math.round(centerlineLengthM(centerline));
  const last = boundaries[boundaries.length - 1];
  if (last && boundaries.length > 1 && Math.abs(last.alongM - lengthM) > MAX_END_MISMATCH_M) {
    issues.push({ path: at(boundaries.length - 1), message: `"${last.name}" must be at the centerline's end, ${lengthM} m, not ${last.alongM} m` });
  }
  return issues;
}

function probeRouteIssues(route: ProbeRoute, index: number, earlier: readonly ProbeRoute[]): LaneConfigIssue[] {
  const issues: LaneConfigIssue[] = [];
  const { southbound, northbound } = route.sectOrds;
  for (const [direction, range] of Object.entries(route.sectOrds)) {
    if (range.from > range.to) issues.push({ path: ["probeRoutes", index, "sectOrds", direction], message: `${route.name}: from ${range.from} is after to ${range.to}` });
  }
  if (earlier.some((other) => other.routeId === route.routeId)) {
    issues.push({ path: ["probeRoutes", index, "routeId"], message: `${route.name}: route ${route.routeId} is listed twice` });
  }
  if (southbound.from <= northbound.to && northbound.from <= southbound.to) {
    issues.push({ path: ["probeRoutes", index, "sectOrds"], message: `${route.name}: the southbound and northbound ranges share a section, so it has no single direction` });
  }
  return issues;
}

function entryExitIssues({ corridor, entryExit }: LaneCorridorData, direction: LaneDirection): LaneConfigIssue[] {
  const offsets = Object.entries(entryExit[direction]).map(([end, point]) => ({ end, offsetM: projectOntoPolyline(corridor.centerline, point).offsetM }));
  const issues = offsets.filter(({ offsetM }) => offsetM > MAX_ENTRY_EXIT_OFFSET_M).map(({ end, offsetM }) => ({ path: ["entryExit", direction, end], message: `lies ${Math.round(offsetM)} m off the centerline, past ${MAX_ENTRY_EXIT_OFFSET_M} m` }));
  const { fromAlongM, toAlongM } = toLegBounds(corridor, entryExit[direction]);
  if (direction === "southbound" ? fromAlongM < toAlongM : fromAlongM > toAlongM) return issues;
  return [...issues, { path: ["entryExit", direction], message: `the entry (${Math.round(fromAlongM)} m along) and the exit (${Math.round(toAlongM)} m) run against ${direction}` }];
}

export function corridorIssues(data: LaneCorridorData): LaneConfigIssue[] {
  const routes = data.probeRoutes.flatMap((route, i) => probeRouteIssues(route, i, data.probeRoutes.slice(0, i)));
  return [...boundaryIssues(data.corridor), ...routes, ...entryExitIssues(data, "southbound"), ...entryExitIssues(data, "northbound")];
}

export function strategyOfRun(config: { strategies: LaneStrategies; laneHours: LaneHours }, run: SequenceKey & Pick<EtaRun, "time">): SequenceStrategy {
  const strategy = strategyOf(config.strategies, run);
  const { from, to } = config.laneHours;
  return strategy.strategy === "busLane" && run.time >= from && run.time < to ? strategy : CAR;
}

export function toLegBounds(corridor: LaneCorridor, ends: CorridorEnds): LegBounds {
  const alongOf = (point: LatLng) => projectOntoPolyline(corridor.centerline, point).alongM;
  return { fromAlongM: alongOf(ends.entry), toAlongM: alongOf(ends.exit) };
}
