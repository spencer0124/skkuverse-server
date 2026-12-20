import type { JongroRouteCapabilities } from "../../bus.types";
import type { JongroArrivalBus } from "../../cache/bus-cache.document";
import type { RealtimeArrival } from "../group/bus-realtime-group.wire";

export type ArrivalState = RealtimeArrival["state"];
export type Crowding = NonNullable<RealtimeArrival["crowding"]>;

export type ArrivalStatePhrases = ReadonlyArray<readonly [ArrivalState, readonly string[]]>;

export interface TimedText {
  minutes: number;
  seconds: number;
}

export interface RouteArrivalFacts {
  seatCount: number | null;
  capabilities: Pick<JongroRouteCapabilities, "occupancy">;
  passThroughOrds: ReadonlySet<number>;
}

export interface TimedArrival {
  bus: JongroArrivalBus;
  arrival: RealtimeArrival;
  travelSeconds: number | null;
}
