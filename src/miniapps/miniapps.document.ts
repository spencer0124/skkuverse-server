import type { LinkActionType } from "../shared/link-action.wire";
import type { DELIVERY_COUNTS, DELIVERY_OUTCOMES } from "./miniapps.constants";
import type { RegistryFile } from "./miniapps.schema";

export type DeliveryCounts = Record<(typeof DELIVERY_COUNTS)[number], number>;

export type DeliveryOutcome = (typeof DELIVERY_OUTCOMES)[number];

export interface DeliveryError {
  outcome: Exclude<DeliveryOutcome, "delivered">;
  error: string;
}

export interface SentNotificationDoc {
  _id: string;
  miniAppId: string;
  title_ko: string;
  body_ko: string;
  title_en: string | null;
  body_en: string | null;
  actionType?: LinkActionType;
  actionValue?: string;
  chipId?: string;
  placeId?: string;
  sentAt: Date;
  delivery: DeliveryCounts | null;
  deliveryError?: DeliveryError;
  idempotencyKey?: string;
}

export interface MiniAppsDatasetDoc {
  _id: string;
  revision: number;
  data: RegistryFile;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredMiniApps = Pick<MiniAppsDatasetDoc, "revision" | "data">;
