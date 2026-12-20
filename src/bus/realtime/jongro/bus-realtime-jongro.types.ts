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
  /** km into the section toward the next stop, three decimals. */
  sectDist: number;
  fullSectDist: number;
  isAtStop: boolean;
  observedAt: string;
  /** seconds to the terminal, 0 only at sectOrd 1; absent when the row carries no number. */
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
