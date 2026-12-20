import type { LatLng } from "../../../shared/lat-lng.types";
import type { EtaSequence } from "../bus-eta.types";

export type LaneDirection = "southbound" | "northbound";

export type SequenceStrategy = { strategy: "car" } | { strategy: "busLane"; direction: LaneDirection };

export interface LaneHours {
  from: string;
  to: string;
}

export interface CorridorBoundary {
  name: string;
  alongM: number;
}

export interface LaneCorridor {
  centerline: LatLng[];
  boundaries: CorridorBoundary[];
}

export interface CorridorEnds {
  entry: LatLng;
  exit: LatLng;
}

export interface SectionRange {
  from: number;
  to: number;
}

export interface ProbeRoute {
  routeId: string;
  name: string;
  sectOrds: Record<LaneDirection, SectionRange>;
}

export type LaneStrategies = Readonly<Record<string, Readonly<Record<string, SequenceStrategy>>>>;
export interface LaneCorridorData {
  corridor: LaneCorridor;
  entryExit: Record<LaneDirection, CorridorEnds>;
  probeRoutes: ProbeRoute[];
}

export interface LaneConfigIssue {
  path: Array<string | number>;
  message: string;
}

export type SequenceKey = Pick<EtaSequence, "serviceId" | "routeType">;

export interface LegBounds {
  fromAlongM: number;
  toAlongM: number;
}

export interface LaneCorridorSnapshot {
  revision: number;
  corridor: LaneCorridor;
  probeRoutes: readonly ProbeRoute[];
  corridorEndsOf(direction: LaneDirection): CorridorEnds;
  legBoundsOf(direction: LaneDirection): LegBounds;
}
