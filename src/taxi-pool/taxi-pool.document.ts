import type { DepartureSpotsDataset } from "./taxi-pool.schema";

export interface TaxiPoolDatasetDoc {
  _id: string;
  revision: number;
  data: DepartureSpotsDataset;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredDepartureSpots = Pick<TaxiPoolDatasetDoc, "revision" | "data">;
