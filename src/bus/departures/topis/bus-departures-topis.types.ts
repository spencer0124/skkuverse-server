import type { DepartureContinuation } from "../../../shared/departure.types";

export interface TopisLegStations {
  boardIndex: number;
  alightIndex: number | null;
}

export interface ServiceSpan {
  startsAt: Date;
  endsAt: Date;
}

export interface BoardHours {
  firstRunAt: Date | null;
  continuation: DepartureContinuation;
  nextServiceAt: Date | null;
}

export interface TopisRide {
  lineId: string;
  boardStopId: string;
  alightStopId: string;
}
