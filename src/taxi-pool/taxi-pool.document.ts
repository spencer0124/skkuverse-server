import type { PlacesDataset } from "./taxi-pool.schema";

export interface TaxiPoolDatasetDoc {
  _id: string;
  revision: number;
  data: PlacesDataset;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredPlaces = Pick<TaxiPoolDatasetDoc, "revision" | "data">;
