import type { TransitLayoutRaw } from "./ui-transit.schema";

export interface TransitLayoutDatasetDoc {
  _id: string;
  revision: number;
  data: TransitLayoutRaw;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredTransitLayout = Pick<TransitLayoutDatasetDoc, "revision" | "data">;
