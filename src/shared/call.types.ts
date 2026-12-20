import type { Call } from "./call.wire";

export type CallInstantKey = "expectedArrivalAt" | "expectedDepartureAt" | "scheduledArrivalAt" | "scheduledDepartureAt";

export type StopCall = Omit<Call, CallInstantKey> & Record<CallInstantKey, Date | null>;

export interface TimetabledStopTime {
  shownAt: Date | null;
  timetableAt: Date | null;
  isEstimated: boolean;
}

export type CallSide = "board" | "alight";

export type RunIdentity = Pick<StopCall, "runId" | "headsign" | "isFirstRun" | "isLastRun">;
