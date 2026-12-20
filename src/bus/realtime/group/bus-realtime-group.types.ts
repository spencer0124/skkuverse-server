import type { HsscBusDoc, JongroArrivalBus, JongroArrivalDoc, JongroBusPositionDoc } from "../../cache/bus-cache.document";
import type { RegistryRoute } from "../../registry/bus-registry.types";
import type { TimedArrival } from "../arrival/bus-realtime-arrival.types";
import type { RealtimeArrival, RealtimeBus, StationEta, TrackedStatus } from "./bus-realtime-group.wire";

export type CachedBusFields = Pick<HsscBusDoc | JongroBusPositionDoc, "sequence" | "carNumber" | "estimatedTime"> &
  Partial<Pick<JongroBusPositionDoc, "latitude" | "longitude">>;

export type CachedArrivalFields = Pick<JongroArrivalDoc, "stationId" | "sequence" | "stationName" | "eta">;

export type JongroRouteStations = Pick<RegistryRoute, "mapping" | "topisIds">;

export type PlacedStationEta = Pick<StationEta, "stationIndex" | "eta">;

export interface GroupView {
  buses: RealtimeBus[];
  stationEtas: StationEta[];
  stationsVersion?: string;
}

export interface JongroBusTracking {
  status: TrackedStatus["status"];
  vehicleId: string;
  observedAt: string;
  crowding: RealtimeArrival["crowding"];
  isLastBus: boolean;
  progress: number;
  segmentMeters: number;
  nextStopInSec: number | null;
  trajectory: TrajectoryKnot[];
}

export interface TrajectoryKnot {
  atMs: number;
  s: number;
}

export interface NextStopBus {
  bus: JongroArrivalBus;
  madeAt: string;
}

export interface VehicleBuses {
  nextStop: NextStopBus | undefined;
  firstNamed: JongroArrivalBus | undefined;
}

export interface TrackingContext {
  stationCount: number;
  turnaroundTopisId: string;
  nextStop: NextStopBus | undefined;
  arrival: Pick<RealtimeArrival, "state" | "crowding" | "isLastBus"> | undefined;
  highestSectOrd?: number;
  namedBuses: readonly NextStopBus[];
}

export type StatusContext = Pick<TrackingContext, "stationCount" | "turnaroundTopisId" | "highestSectOrd"> & { nextStopState: string | undefined };

export interface PlacedArrivalRow {
  stationIndex: number;
  madeAtMs: number | null;
  slots: TimedArrival[];
}

export interface TrackedPosition {
  position: JongroBusPositionDoc;
  tracking: JongroBusTracking;
  checkedAt: Date;
}

export interface JongroReading {
  route: RegistryRoute;
  rows: PlacedArrivalRow[];
  positions: TrackedPosition[];
  arrivalsCheckedAt: Date | null;
  positionsCheckedAt: Date | null;
}

export interface DeprecatedCaller {
  appVersion: string | null;
  platform: string | null;
}
