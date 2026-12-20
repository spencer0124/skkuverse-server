import type { I18n, SupportedLang } from "../../infra/types";
import type { Campus } from "../../shared/campus.wire";
import type { LatLng } from "../../shared/lat-lng.types";
import type { ServedSequenceStop, ServedStop } from "../bus.wire";
import type { HsscLineStation, StopArea } from "./bus-stops.document";

export interface StopPhoto { original: string; localized?: Partial<Record<SupportedLang, string>> }

export interface StopPanorama { panoId: string; pan: number; tilt: number; fov: number }

export interface GuidePlace {
  id: string;
  kind: "subwayExit";
  number: number;
  name: I18n;
  coords: LatLng;
}

export interface GuideWalk {
  from: string;
  to: string;
  path: LatLng[];
}

export interface StopGuide { places?: GuidePlace[]; walks?: GuideWalk[] }

export interface ScheduleStop {
  id: string;
  name: I18n;
  detail?: I18n;
  coords?: LatLng;
  photo?: StopPhoto;
  panorama?: StopPanorama;
  guide?: StopGuide;
  subwayStationId?: string;
  arsIds?: string[];
  topisIds?: string[];
  campus?: Campus;
}

export interface SequenceStop {
  stopId?: string;
  label?: I18n;
  note?: I18n;
  detail?: I18n;
  action: "board" | "alight";
  timing: "scheduled" | "estimated";
}

export interface ScheduleStopCatalog {
  stops: ScheduleStop[];
  sequences: Record<string, Record<string, SequenceStop[]>>;
}

export type EtaOptIns = ReadonlyMap<string, readonly string[]>;

export interface ResolvedStops {
  sequences: Record<string, Record<string, ServedSequenceStop[]>>;
  stops: ServedStop[];
}

export type BusStopsSnapshot = Readonly<{ revision: number; catalog: Readonly<ScheduleStopCatalog>; hssc: readonly HsscLineStation[]; stopIdByArsId: ReadonlyMap<string, string>; stopIdByTopisId: ReadonlyMap<string, string>; stopAreas: readonly StopArea[] }>;
