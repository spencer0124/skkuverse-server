import type { HsscRouteLineData } from "./bus-hssc-route-line.types";

export interface HsscRouteLineDatasetDoc {
  _id: string;
  revision: number;
  data: HsscRouteLineData;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredHsscRouteLine = Pick<HsscRouteLineDatasetDoc, "revision" | "data">;
