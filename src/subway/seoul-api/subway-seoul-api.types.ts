import type { TrainNumbering } from "../subway.types";

export interface CountdownPlatform {
  platformId: string;
  trainNumbers: TrainNumbering;
}

export interface PositionPlatformIds {
  platformIdByStatnId: ReadonlyMap<string, string>;
  platformIdByName: ReadonlyMap<string, string>;
}
