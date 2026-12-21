import { MAX_NAVER_WAYPOINTS } from "../bus.constants";

export const BUS_STOPS_DATASET = "bus-stops";

export const BUS_STOPS_LOG_INTERVAL_MS = 60_000;

export const PANO_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export const TOPIS_STATION_ID_PATTERN = /^\d{9}$/;

export const MAX_WALK_M = 500;

export const MAX_ETA_STOPS = MAX_NAVER_WAYPOINTS + 2;

export const STOP_END = "stop";

export const OPTIONAL_LANGS = ["en", "zh"] as const;

export const MAX_STOP_AREA_RADIUS_M = 150;
