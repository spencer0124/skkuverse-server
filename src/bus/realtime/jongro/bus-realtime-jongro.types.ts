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
  sectDist: number;
  fullSectDist: number;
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
  sectDist: number;
  observedAt: string;
  isStationary: boolean;
  atStopSince?: string;
}
