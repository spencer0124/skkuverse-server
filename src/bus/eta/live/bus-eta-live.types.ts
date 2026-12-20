import type { DailyCap } from "../../../shared/daily-cap.util";
import type { ShuttleEtaDoc } from "../bus-eta.document";
import type { EtaRun, EtaSequence } from "../bus-eta.types";
import type { SequenceStrategy } from "../lane/bus-eta-lane.types";
import type { BusEtaTravelService } from "../travel/bus-eta-travel.service";

export type LiveTravel = Pick<BusEtaTravelService, "strategyOfRun" | "corridor" | "fetchOffsets" | "fetchCorridorRoute" | "legTime" | "prime">;

export interface LiveEtaDeps {
  sequences(): Promise<readonly EtaSequence[]>;
  runsOn(sequence: EtaSequence, date: string): Promise<EtaRun[]>;
  travel: LiveTravel;
  readEtas(serviceIds: string[], dates: string[]): Promise<ShuttleEtaDoc[]>;
  writeEtas(docs: ShuttleEtaDoc[]): Promise<unknown>;
  cap: DailyCap;
}

export interface LiveTickResult {
  calls: number;
  written: number;
}

export interface LiveWork {
  fix: EtaRun[];
  inWindow: EtaRun[];
  fallback: ShuttleEtaDoc[];
  stale: boolean;
}

export type RunPhase = "idle" | "window" | "departed" | "late";

export interface ModelGroup {
  strategy: SequenceStrategy;
  fix: EtaRun[];
  inWindow: EtaRun[];
}

export type LiveUpstream = "naver" | "topis" | "schedule" | "corridor";
