import { withKstOffset } from "../../../shared/kst-offset.util";
import type { JongroArrivalDoc, JongroBusPositionDoc } from "../../cache/bus-cache.document";
import {
  ASSUMED_SPEED_METERS_PER_SECOND,
  DWELL_SECONDS,
  MAX_FIRST_KNOT_FRACTION,
  MIN_SEGMENT_SECONDS,
  TRAJECTORY_STOPS_AHEAD,
} from "./bus-realtime-group.constants";
import type { RealtimeArrival, RealtimeBus } from "./bus-realtime-group.wire";
import type {
  CachedArrivalFields,
  StatusContext,
  JongroBusTracking,
  JongroRouteStations,
  NextStopBus,
  PlacedStationEta,
  TrackingContext,
  TrajectoryKnot,
  VehicleBuses,
} from "./bus-realtime-group.types";

function toStationEta(route: JongroRouteStations, arrival: CachedArrivalFields): PlacedStationEta | null {
  if (!arrival.eta) return null;
  const ordIndex = parseInt(arrival.sequence, 10) - 1;
  if (route.topisIds[ordIndex] === arrival.stationId) return { stationIndex: ordIndex, eta: arrival.eta };
  const station = route.mapping[arrival.stationId];
  return station ? { stationIndex: station.sequence - 1, eta: arrival.eta } : null;
}

// a row is placed by its ord, confirmed by the stop ID there, since a loop lists its terminal
// twice (02: ord 1 departing, ord 27 arriving). Names never match: TOPIS renames stops without notice,
// and loops pass same-named stops twice.
export function toStationEtas(route: JongroRouteStations, arrivals: readonly CachedArrivalFields[] | undefined): PlacedStationEta[] {
  return (arrivals ?? [])
    .map((arrival) => toStationEta(route, arrival))
    .filter((eta): eta is PlacedStationEta => eta !== null);
}

export function toNamedBuses(rows: readonly Pick<JongroArrivalDoc, "eventDate" | "buses">[], vehicleId: string): NextStopBus[] {
  return rows
    .flatMap((row) => row.buses.filter((bus) => bus.vehId === vehicleId).map((bus) => ({ bus, madeAt: row.eventDate })))
    .sort((a, b) => a.bus.staOrd - b.bus.staOrd);
}

export function toVehicleBuses(rows: readonly Pick<JongroArrivalDoc, "eventDate" | "buses">[], vehicleId: string, sectOrd: number): VehicleBuses {
  const named = toNamedBuses(rows, vehicleId);
  return { nextStop: named.find(({ bus }) => bus.staOrd === sectOrd + 1), firstNamed: named[0]?.bus };
}

export function toHighestSectOrd(rows: readonly Pick<JongroArrivalDoc, "buses">[], vehicleId: string): number | undefined {
  const sectOrds = rows.flatMap((row) => row.buses.filter((bus) => bus.vehId === vehicleId).map((bus) => bus.sectOrd));
  return sectOrds.length > 0 ? Math.max(...sectOrds) : undefined;
}

const MIN_LAGGING_SECTION_GAP = 2;

export function isLaggingPosition(position: Pick<JongroBusPositionDoc, "sequence">, highestSectOrd: number | undefined): boolean {
  return highestSectOrd !== undefined && highestSectOrd - Number(position.sequence) >= MIN_LAGGING_SECTION_GAP;
}

export function toTrackedStatus(
  position: JongroBusPositionDoc,
  { stationCount, turnaroundTopisId, nextStopState, highestSectOrd }: StatusContext,
): JongroBusTracking["status"] {
  if (isLaggingPosition(position, highestSectOrd)) return "running";
  const stationIndex = Number(position.sequence) - 1;
  const isLastIndex = stationIndex >= stationCount - 1;
  const isAtTerminal = stationIndex === 0 || isLastIndex || position.stationId === turnaroundTopisId;
  if ((position.isStationary && isAtTerminal) || nextStopState === "waiting") return "waiting";
  return position.isAtStop || isLastIndex ? "atStop" : "running";
}

export function toProgress(sectDist: number, fullSectDist: number): number {
  return fullSectDist > 0 ? Math.min(1, Math.max(0, sectDist / fullSectDist)) : 0;
}

export function toMadeAtMs(mkTm: string): number | null {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.\d+)?$/.exec(mkTm.trim());
  return match ? Date.parse(withKstOffset(`${match[1]}T${match[2]}`)) : null;
}

export function toNextStopInSec(nextStop: NextStopBus | undefined, observedAt: string): number | null {
  const madeAtMs = nextStop ? toMadeAtMs(nextStop.madeAt) : null;
  if (!nextStop || madeAtMs === null) return null;
  return Math.max(0, Math.round(nextStop.bus.traTime - (Date.parse(observedAt) - madeAtMs) / 1000));
}

function toDepartureMs({ atStopSince }: Pick<JongroBusPositionDoc, "atStopSince">, observedAtMs: number): number {
  const dwelledSeconds = atStopSince ? Math.max(0, (observedAtMs - Date.parse(atStopSince)) / 1000) : 0;
  return observedAtMs + Math.max(0, DWELL_SECONDS - dwelledSeconds) * 1000;
}

function toStopArrivalMs(position: JongroBusPositionDoc, row: NextStopBus | undefined, start: { isNextStop: boolean; progress: number; departureMs: number }): number | null {
  const inSec = toNextStopInSec(row, position.observedAt);
  if (inSec !== null) return Date.parse(position.observedAt) + inSec * 1000;
  if (!start.isNextStop || position.fullSectDist <= 0) return null;
  const remainingMeters = Math.round((1 - start.progress) * position.fullSectDist * 1000);
  return start.departureMs + Math.round(remainingMeters / ASSUMED_SPEED_METERS_PER_SECOND) * 1000;
}

export function toTrajectory(position: JongroBusPositionDoc, status: JongroBusTracking["status"], { stationCount, namedBuses }: Pick<TrackingContext, "stationCount" | "namedBuses">): TrajectoryKnot[] {
  if (status === "waiting") return [];
  const stationIndex = Number(position.sequence) - 1;
  const observedAtMs = Date.parse(position.observedAt);
  const progress = status === "running" ? toProgress(position.sectDist, position.fullSectDist) : 0;
  const knots: TrajectoryKnot[] = [{ atMs: observedAtMs, s: stationIndex + Math.min(progress, MAX_FIRST_KNOT_FRACTION) }];
  const lastIndex = stationCount - 1;
  if (stationIndex >= lastIndex) return knots;
  const departureMs = status === "atStop" ? toDepartureMs(position, observedAtMs) : observedAtMs;
  if (departureMs > observedAtMs) knots.push({ atMs: departureMs, s: stationIndex });
  let previousMs = departureMs;
  for (let index = stationIndex + 1; index <= Math.min(stationIndex + TRAJECTORY_STOPS_AHEAD, lastIndex); index++) {
    const row = namedBuses.find(({ bus }) => bus.staOrd === index + 1);
    const arrivalMs = toStopArrivalMs(position, row, { isNextStop: index === stationIndex + 1, progress, departureMs });
    if (arrivalMs === null) break;
    previousMs = Math.max(arrivalMs, previousMs + MIN_SEGMENT_SECONDS * 1000);
    knots.push({ atMs: previousMs, s: index });
  }
  return knots;
}

export function toJongroBusTracking(position: JongroBusPositionDoc, context: TrackingContext): JongroBusTracking {
  const status = toTrackedStatus(position, { ...context, nextStopState: context.nextStop ? context.arrival?.state : undefined });
  const isRunning = status === "running";
  return {
    status,
    vehicleId: position.vehicleId,
    observedAt: position.observedAt,
    crowding: context.arrival?.crowding ?? null,
    isLastBus: context.arrival?.isLastBus ?? false,
    progress: isRunning ? toProgress(position.sectDist, position.fullSectDist) : 0,
    segmentMeters: Math.round(position.fullSectDist * 1000),
    nextStopInSec: isRunning ? toNextStopInSec(context.nextStop, position.observedAt) : null,
    trajectory: toTrajectory(position, status, context),
  };
}

export function toWaitingArrival(arrival: RealtimeArrival): RealtimeArrival {
  return { ...arrival, state: "waiting", minutes: null };
}

export function toWaitingVehicleIds(buses: readonly RealtimeBus[]): Set<string> {
  return new Set(buses.flatMap((bus) => (bus.kind === "tracked" && bus.tracked.status === "waiting" ? [bus.tracked.vehicleId] : [])));
}
