import type { SubwayDirection, TrainState } from "./subway.types";

export interface StoredTrainArrival {
  trainNo: string;
  destination: string;
  express: boolean;
  arrivalAt: Date;
  source: "live" | "estimated" | "scheduled";
  isFirstTrain: boolean;
  position: { stationId: string; state: TrainState } | null;
  isLastRun?: boolean;
  scheduledArrivalAt?: Date | null;
  scheduledDepartureAt?: Date | null;
  passedPlatformIds?: readonly string[];
}

export interface SubwayArrivalsDoc {
  _id: string;
  generatedAt: Date;
  serviceDate: string;
  directions: Readonly<Record<SubwayDirection, readonly StoredTrainArrival[]>>;
}
