import type { I18n } from "../../infra/types";
import type { TransferLine } from "../bus.types";
import type { ScheduleStopCatalog } from "./bus-stops.types";

export interface HsscLineStation {
  stopId: string | null;
  name: string;
  subtitle?: string;
  isFirstStation: boolean;
  isLastStation: boolean;
  isRotationStation: boolean;
  isAlightOnly?: boolean;
  transferLines: TransferLine[];
}

export interface TopisStopOverlay {
  name?: { en?: string; zh?: string };
  subwayStationId?: string;
}

export interface StopArea {
  id: string;
  name: I18n;
  stopIds: string[];
}

export interface BusStopsData extends ScheduleStopCatalog {
  hssc: { stations: HsscLineStation[] };
  topis?: Record<string, TopisStopOverlay>;
  stopAreas?: StopArea[];
}

export interface BusStopsDatasetDoc {
  _id: string;
  revision: number;
  data: BusStopsData;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredBusStops = Pick<BusStopsDatasetDoc, "revision" | "data">;
