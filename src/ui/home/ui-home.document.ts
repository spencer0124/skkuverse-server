import type { HomeLayoutRaw } from "./ui-home.schema";

export interface HomeLayoutDatasetDoc {
  _id: string;
  revision: number;
  data: HomeLayoutRaw;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredHomeLayout = Pick<HomeLayoutDatasetDoc, "revision" | "data">;
