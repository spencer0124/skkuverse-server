import type { CheckedLayerSets } from "./map-layer-set.types";

export interface MapLayerSetsDatasetDoc {
  _id: string;
  revision: number;
  data: { layerSets: unknown[] };
  updatedAt: Date;
  updatedBy: string;
}

export type StoredLayerSets = Pick<MapLayerSetsDatasetDoc, "revision"> & { data: CheckedLayerSets };
