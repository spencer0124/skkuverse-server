import type { LatLng } from "../shared/lat-lng.types";
import type { JOURNEY_PLACE_KINDS, JOURNEY_SOURCE_IDS } from "./journey.constants";

export type JourneySourceId = (typeof JOURNEY_SOURCE_IDS)[number];
export type PlaceKind = (typeof JOURNEY_PLACE_KINDS)[number];

export interface PlaceRef {
  kind: PlaceKind;
  id: string;
}

export interface LegEnds {
  from: string;
  to: string;
}

export interface CitedPlace {
  ref: string;
  path: Array<string | number>;
  role: "routeEnd" | "rideStop" | "walkEnd" | "transferAt";
  platformId: string | null;
}

export interface JourneyReference {
  dataset: "bus-stops";
  id: string;
  path: Array<string | number>;
}

export interface JourneyIssue {
  path: Array<string | number>;
  message: string;
  warning?: true;
}

type SequenceStopRef = { stopId?: string; action: "board" | "alight" };

export interface JourneyCatalog {
  stopCoordsOf: ((stopId: string) => LatLng | null | undefined) | null;
  buildingCoords: ReadonlyMap<string, LatLng | null> | null;
  stationCoords: ReadonlyMap<string, LatLng | null>;
  platformIdsByStation: ReadonlyMap<string, ReadonlySet<string>>;
  sequencesByService: Readonly<Record<string, Readonly<Record<string, readonly SequenceStopRef[]>>>> | null;
  subwayRideIssueOf: ((ride: { lineId: string; boardPlatformId: string; alightPlatformId: string }) => string | null) | null;
  topisRideIssueOf: ((ride: { lineId: string; boardStopId: string; alightStopId: string }) => string | null) | null;
}
