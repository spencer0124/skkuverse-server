import type { SupportedLang } from "../../../infra/types";
import type { LatLng } from "../../../shared/lat-lng.types";
import type { Place } from "../../../shared/place.wire";
import type { SubwayRegistry } from "../../subway.types";
import type { ScheduledStop, ScheduledTrain } from "../subway-timetable.types";

export interface LegTrain {
  train: ScheduledTrain;
  boardStop: ScheduledStop;
  alightStop: ScheduledStop | null;
}

export interface SubwayRide {
  lineId: string;
  boardPlatformId: string;
  alightPlatformId: string;
}

export interface RideStopCatalog {
  registry: SubwayRegistry;
  coordsOf: (stationId: string) => LatLng | null;
  lang: SupportedLang;
}

export type RideStopsOf = (train: ScheduledTrain) => Place[] | null;
