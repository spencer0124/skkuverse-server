import type { BusServiceNotices } from "./bus-schedule-content.schema";

export interface BusServiceNoticesDatasetDoc {
  _id: string;
  revision: number;
  data: BusServiceNotices;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredServiceNotices = Pick<BusServiceNoticesDatasetDoc, "revision" | "data">;

