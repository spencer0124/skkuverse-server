import type { LatLng } from "../../shared/lat-lng.types";
import type { StopAliases } from "../bus.types";
import type { BusStopsSnapshot, ScheduleStop, SequenceStop } from "../stops/bus-stops.types";

export interface IndexedPole {
  arsId: string | null;
  topisId: string;
  stationName: string;
}

export interface JongroStopRoute {
  kind: "jongro";
  groupId: string;
  stationIndex: number;
  towards: string | null;
  stationsVersion: string;
}

export interface HsscStopRoute {
  kind: "hssc";
  groupId: string;
  stationIndex: number;
}

export type ShuttleStopRoute = Pick<SequenceStop, "action"> & {
  kind: "shuttle";
  groupId: string;
  serviceId: string;
  routeType: string;
  sequenceIndex: number;
};

export type StopRoute = JongroStopRoute | HsscStopRoute | ShuttleStopRoute;

export interface IndexedStop {
  id: string;
  localStop: ScheduleStop | null;
  poles: IndexedPole[];
  routes: StopRoute[];
  stopAreaId?: string;
}

export interface StopIndex extends StopAliases {
  snapshot: BusStopsSnapshot;
  stopById: ReadonlyMap<string, IndexedStop>;
  unmatchedArsIds: readonly string[];
  unmatchedTopisIds: readonly string[];
  unmatchedStopAreaMembers: ReadonlyArray<{ stopAreaId: string; memberId: string }>;
  registryFailure?: unknown;
}

export interface FoundStop extends IndexedStop {
  snapshot: BusStopsSnapshot;
  coords: LatLng | null;
}

export type LocatedStop = Omit<FoundStop, "snapshot">;

export interface StopList { snapshot: BusStopsSnapshot; stops: LocatedStop[]; isPartial: boolean }
