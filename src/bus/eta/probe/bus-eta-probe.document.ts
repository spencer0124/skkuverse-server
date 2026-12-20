import type { LaneDirection } from "../lane/bus-eta-lane.types";

export interface BusLaneSpanDoc {
  _id: string;
  routeId: string;
  vehId: string;
  direction: LaneDirection;
  fromAlongM: number;
  toAlongM: number;
  fromAt: Date;
  toAt: Date;
  speedKmh: number;
  expiresAt: Date;
}
