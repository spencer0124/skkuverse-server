import type { ArrivalSource } from "../estimate/subway-estimate.types";
import type { SubwayDirection, TrainState } from "../subway.types";

export interface SubwayEventDoc {
  at: Date;
  meta: { line: string; trainNo: string };
  stationId: string;
  state: TrainState;
  source: string;
}

export type PredictionStatus = "open" | "resolved" | "unresolved";

export interface SubwayPredictionDoc {
  serviceDate: string;
  trainNo: string;
  stationId: string;
  horizonMin: number;
  direction: SubwayDirection;
  source: ArrivalSource;
  predictedAt: Date;
  madeAt: Date;
  status: PredictionStatus;
  observedAt: Date | null;
  observedState: TrainState | null;
  resolvedAt: Date | null;
  errorSec: number | null;
}
