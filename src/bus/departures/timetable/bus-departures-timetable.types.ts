import type { SequenceStop } from "../../stops/bus-stops.types";

export interface LegStops {
  board: { index: number; action: SequenceStop["action"] };
  alight: { index: number; action: SequenceStop["action"] } | null;
}

export type LegStopsByRouteType = ReadonlyMap<string, LegStops>;
