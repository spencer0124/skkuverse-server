import type { LaneCorridorData } from "./bus-eta-lane.types";

export interface BusLaneCorridorDatasetDoc {
  _id: string;
  revision: number;
  data: LaneCorridorData;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredLaneCorridor = Pick<BusLaneCorridorDatasetDoc, "revision" | "data">;
