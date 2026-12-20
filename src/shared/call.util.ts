import type { CallInstantKey, CallSide, RunIdentity, StopCall, TimetabledStopTime } from "./call.types";
import type { Call } from "./call.wire";
import { toKstInstant } from "./kst-date.util";

const toServedInstant = (at: Date | null): string | null => (at === null ? null : toKstInstant(at.getTime()));

export function toCall(stopCall: StopCall): Call {
  return {
    status: stopCall.status,
    expectedArrivalAt: toServedInstant(stopCall.expectedArrivalAt),
    expectedDepartureAt: toServedInstant(stopCall.expectedDepartureAt),
    scheduledArrivalAt: toServedInstant(stopCall.scheduledArrivalAt),
    scheduledDepartureAt: toServedInstant(stopCall.scheduledDepartureAt),
    basis: stopCall.basis,
    stopsAway: stopCall.stopsAway,
    runId: stopCall.runId,
    vehicleId: stopCall.vehicleId,
    headsign: stopCall.headsign,
    isFirstRun: stopCall.isFirstRun,
    isLastRun: stopCall.isLastRun,
    isExpress: stopCall.isExpress,
    providerText: stopCall.providerText,
  };
}

export function toCallTime(call: Pick<StopCall, CallInstantKey>): Date | null {
  return call.expectedDepartureAt ?? call.scheduledDepartureAt ?? call.expectedArrivalAt ?? call.scheduledArrivalAt;
}

export function toBoardTime(call: Pick<StopCall, CallInstantKey>): Date | null {
  const at = toCallTime(call);
  return at && call.expectedArrivalAt && call.expectedArrivalAt > at ? call.expectedArrivalAt : at;
}

export function toAlightTime(call: Pick<StopCall, CallInstantKey>): Date | null {
  return call.expectedArrivalAt ?? call.scheduledArrivalAt ?? call.expectedDepartureAt ?? call.scheduledDepartureAt;
}

export function toTimetabledCall({ shownAt, timetableAt, isEstimated }: TimetabledStopTime, side: CallSide, run: RunIdentity): StopCall {
  const isShownEstimate = shownAt !== null && isEstimated;
  const [expected, scheduled] = isShownEstimate ? [shownAt, timetableAt] : [null, shownAt];
  const departure = side === "board" ? { expected, scheduled } : { expected: null, scheduled: null };
  const arrival = side === "alight" ? { expected, scheduled } : { expected: null, scheduled: null };
  return {
    status: "scheduled",
    ...{ expectedArrivalAt: arrival.expected, expectedDepartureAt: departure.expected, scheduledArrivalAt: arrival.scheduled, scheduledDepartureAt: departure.scheduled },
    basis: isShownEstimate ? "estimate" : "timetable",
    ...{ stopsAway: null, runId: run.runId, vehicleId: null, headsign: run.headsign },
    ...{ isFirstRun: run.isFirstRun, isLastRun: run.isLastRun, isExpress: null, providerText: null },
  };
}
