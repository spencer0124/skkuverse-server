import type { SubwayStationCoordsData } from "./subway-station-coords.types";

export interface SubwayStationCoordsDatasetDoc {
  _id: string;
  revision: number;
  data: SubwayStationCoordsData;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredStationCoords = Pick<SubwayStationCoordsDatasetDoc, "revision" | "data">;
