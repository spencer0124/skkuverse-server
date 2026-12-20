import type { SupportedLang } from "../infra/types";
import type { StopCall } from "./call.types";
import type { Place } from "./place.wire";
import type { Vehicle } from "./vehicle.wire";

export interface DepartureQuery {
  lineId: string;
  boardStopId: string;
  alightStopId: string | null;
  from: Date;
  until: Date;
  lang: SupportedLang;
}

export interface Departure {
  lineId: string;
  board: StopCall;
  alight: StopCall | null;
  observedAt: Date | null;
  stops?: readonly Place[] | null;
}

export type DepartureContinuation = { kind: "listed" } | { kind: "headway"; headwaySec: number; serviceEndsAt: Date | null };

export interface DepartureBoard {
  departures: readonly Departure[];
  vehicles: Readonly<Record<string, Vehicle>>;
  continuation: DepartureContinuation;
  nextServiceAt: Date | null;
  stops?: readonly Place[];
}

export interface DepartureSource {
  listDepartures(query: DepartureQuery): Promise<DepartureBoard>;
}
