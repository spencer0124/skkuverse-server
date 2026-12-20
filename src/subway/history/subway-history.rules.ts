import { APPROACH_LEAD_MS } from "../subway.constants";
import type { TrainEvent, TrainState } from "../subway.types";
import { PREDICTION_HORIZONS_MIN, UNRESOLVED_AFTER_MS } from "./subway-history.constants";
import type { SubwayPredictionDoc } from "./subway-history.document";
import type { ObservedArrival, PredictionMade } from "./subway-history.types";

const MINUTE_MS = 60_000;
const SECOND_MS = 1000;

export function toCrossedHorizons(previousLeadMs: number | undefined, leadMs: number): number[] {
  if (previousLeadMs === undefined) return [];
  return PREDICTION_HORIZONS_MIN.filter((horizonMin) => previousLeadMs > horizonMin * MINUTE_MS && leadMs <= horizonMin * MINUTE_MS);
}

export function toObservedArrivalAt(event: Pick<TrainEvent, "state" | "stateChangedAt">): Date | null {
  if (event.state === "departed") return null;
  const leadMs = event.state === "approaching" ? APPROACH_LEAD_MS : 0;
  return new Date(event.stateChangedAt.getTime() + leadMs);
}

export function toErrorSec(predictedAt: Date, observedAt: Date): number {
  return (predictedAt.getTime() - observedAt.getTime()) / SECOND_MS;
}

export function toUnresolvedCutoff(now: Date): Date {
  return new Date(now.getTime() - UNRESOLVED_AFTER_MS);
}

export function toPredictionDoc(made: PredictionMade): SubwayPredictionDoc {
  const { serviceDate, platformId: stationId, direction, horizonMin, train, madeAt } = made;
  const prediction = { serviceDate, trainNo: train.trainNo, stationId, horizonMin, direction, source: train.source, predictedAt: train.arrivalAt, madeAt };
  return { ...prediction, status: "open", observedAt: null, observedState: null, resolvedAt: null, errorSec: null };
}

const REPLACEABLE_OBSERVED_STATES: Readonly<Record<TrainState, readonly (TrainState | null)[]>> = {
  approaching: [null],
  arrived: [null, "approaching"],
  departed: [],
};

export function toReplaceableObservedStates(observedState: TrainState): readonly (TrainState | null)[] {
  return REPLACEABLE_OBSERVED_STATES[observedState];
}

export function isResolvableBy(
  record: Pick<SubwayPredictionDoc, "status" | "observedState" | "madeAt" | "predictedAt">,
  arrival: Pick<ObservedArrival, "observedState">,
  seenAt: Date,
): boolean {
  const isMadeBeforeSeen = record.madeAt.getTime() < seenAt.getTime();
  const isWithinUnresolvedWindow = record.predictedAt.getTime() >= toUnresolvedCutoff(seenAt).getTime();
  const isReplaceable = toReplaceableObservedStates(arrival.observedState).includes(record.observedState);
  return record.status !== "unresolved" && isMadeBeforeSeen && isWithinUnresolvedWindow && isReplaceable;
}
