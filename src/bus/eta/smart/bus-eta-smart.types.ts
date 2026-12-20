import type { SmartSchedule } from "../../schedule/bus-schedule.wire";
import type { SequenceStop } from "../../stops/bus-stops.types";
import type { ShuttleEtaDoc } from "../bus-eta.document";

export type EtaSource = "frozen" | "live" | "predicted";

export interface ServedEstimate {
  offsetsSec: number[];
  source: EtaSource;
  updatedAt: Date;
}

export type EstimatePick = (docs: readonly ShuttleEtaDoc[], now: Date) => Map<string, ServedEstimate>;

export interface EstimateInputs {
  routeTypes: readonly string[];
  sequences: Readonly<Record<string, readonly SequenceStop[]>>;
  estimates: ReadonlyMap<string, ServedEstimate>;
  latestEstimates?: ReadonlyMap<string, ServedEstimate>;
}

export interface RunStopTime {
  shownAt: Date | null;
  isEstimated: boolean;
  latestEstimateAt: Date | null;
  timetableAt: Date | null;
}

export interface ShuttleRun {
  runId: string;
  routeType: string;
  date: string;
  departureAt: Date;
  isFirstOfDay: boolean;
  isLastOfDay: boolean;
  stopTimes: RunStopTime[];
  estimate: Pick<ServedEstimate, "source" | "updatedAt"> | null;
}

export interface RunWindow {
  from: Date;
  weekCount: 1 | 2;
}

export interface RunList {
  status: SmartSchedule["status"];
  runs: ShuttleRun[];
}
