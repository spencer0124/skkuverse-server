import type { SubwayTopologyData } from "./subway-topology.types";

export interface SubwayTopologyDatasetDoc {
  _id: string;
  revision: number;
  data: SubwayTopologyData;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredSubwayTopology = Pick<SubwayTopologyDatasetDoc, "revision" | "data">;
