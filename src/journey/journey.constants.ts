export const JOURNEY_ROUTES_DATASET = "journey-routes";

export const JOURNEY_SOURCE_IDS = ["busTimetable", "subway", "topis"] as const;

export const JOURNEY_PLACE_KINDS = ["bus_stop", "bus_stop_area", "subway_station", "skku_building"] as const;

const ID_SOURCE = "[a-z0-9-]{1,128}";
export const JOURNEY_ID_PATTERN = new RegExp(`^${ID_SOURCE}$`);
export const PLACE_REF_PATTERN = new RegExp(`^(${JOURNEY_PLACE_KINDS.join("|")}):(${ID_SOURCE})$`);

export const MAX_LEG_MINUTES = 240;
export const MAX_WALK_DISTANCE_M = 20_000;
export const MAX_CATCH_MARGIN_SEC = 300;

export const JOURNEY_LOG_INTERVAL_MS = 60_000;
