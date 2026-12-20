import type { CountdownPlatform } from "../seoul-api/subway-seoul-api.types";
import type { TrainMapLine } from "../seoul-trainmap/subway-seoul-trainmap.types";
import type { ProviderObservations, SubwayProvider, TrainNumbering } from "../subway.types";

export interface SeoulLine {
  subwayId: string;
  lineName: string;
  trainMapLine?: string | undefined;
  trainNumbers: TrainNumbering;
  platformIdByStatnId: ReadonlyMap<string, string>;
  platformIdByApiName: ReadonlyMap<string, string>;
  platformIdByTrainMapName: ReadonlyMap<string, string>;
}

export interface SeoulStation {
  seoulName: string;
  platformByStatnId: ReadonlyMap<string, CountdownPlatform>;
}

export interface SettledObservations extends ProviderObservations {
  failures: readonly unknown[];
}

export interface SettledProvider extends SubwayProvider {
  observe(): Promise<SettledObservations>;
}

export interface PolledNetwork {
  revision: number;
  seoulLines: readonly SeoulLine[];
  seoulStations: readonly SeoulStation[];
  trainMapLines: readonly TrainMapLine[];
}
