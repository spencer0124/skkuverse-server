import type { Kilometers } from "../../bus.types";
import type { JongroBusType } from "../../cache/bus-cache.document";

export interface JongroBusSighting {
  stationId: string;
  latitude: string;
  longitude: string;
  carNumber: string;
  plainNo: string;
  turnaroundStationId?: string;
  vehicleId: string;
  sectOrd: number;
  sectDist: Kilometers;
  fullSectDist: Kilometers;
  isAtStop: boolean;
  observedAt: string;
  lastStTm?: number;
  busType?: JongroBusType;
}

export interface JongroBusDwell {
  firstSeenAt: string;
  dwellSeconds: number;
}

export type JongroBusTiming = JongroBusDwell & { isStationary: boolean; atStopSince?: string };

export interface JongroVehicleObservation {
  sectOrd: number;
  sectDist: Kilometers;
  observedAt: string;
  isStationary: boolean;
  atStopSince?: string;
}
