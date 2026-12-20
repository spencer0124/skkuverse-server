import { toKstInstant } from "../../../shared/kst-date.util";
import type { StopCall } from "../../../shared/call.types";
import type { Vehicle, VehiclePosition } from "../../bus.wire";
import type { HsscEta } from "../../realtime/hssc-eta/bus-realtime-hssc-eta.types";
import type { HsscLiveBus } from "./bus-live-hssc.types";

type Knot = { atMs: number; s: number };

function toExpectedArrivalAt(eta: HsscEta): Date | null {
  return eta.status === "enRoute" ? eta.arrivesAt : null;
}

export function toHsscCall(eta: HsscEta): StopCall {
  return {
    status: eta.status,
    expectedArrivalAt: toExpectedArrivalAt(eta),
    ...{ expectedDepartureAt: null, scheduledArrivalAt: null, scheduledDepartureAt: null },
    basis: "estimate",
    stopsAway: eta.stopsAway,
    runId: null,
    vehicleId: eta.vehicleId,
    ...{ headsign: null, isFirstRun: null, isLastRun: null, isExpress: null, providerText: null },
  };
}

export function toHsscPositionStatus({ anchor, isAtStopPosition, isLayingOver }: HsscLiveBus): VehiclePosition["status"] {
  if (isLayingOver) return "waitingToDepart";
  return !anchor.isDeparted && isAtStopPosition ? "atStop" : "inTransit";
}

function toKnots({ anchor, stationIndex, departsAt, lapTimes }: HsscLiveBus): Knot[] {
  const knots: Knot[] = [{ atMs: anchor.since.getTime(), s: stationIndex }];
  if (departsAt) knots.push({ atMs: departsAt.getTime(), s: stationIndex });
  lapTimes.forEach((time, ahead) => {
    const position = stationIndex + ahead + 1;
    knots.push({ atMs: time.arrivesAt.getTime(), s: position });
    if (time.departsAt) knots.push({ atMs: time.departsAt.getTime(), s: position });
  });
  return knots;
}

export function toHsscTrajectory(bus: HsscLiveBus): Vehicle["trajectory"] {
  if (bus.lapTimes.length === 0) return null;
  let previousMs = -Infinity;
  return toKnots(bus).map((knot) => {
    previousMs = Math.max(knot.atMs, previousMs);
    return { at: toKstInstant(previousMs), s: knot.s };
  });
}
