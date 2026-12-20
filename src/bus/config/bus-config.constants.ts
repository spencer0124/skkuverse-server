import { STOP_SERVICE_IDS_BY_GROUP_ID } from "../bus.constants";

export const SKKU_GREEN = "003626";
export const HAKBU_BLUE = "1565C0";
export const FASTTRACK_ORANGE = "E65100";

export const CAMPUS_SERVICE_IDS = STOP_SERVICE_IDS_BY_GROUP_ID.campus;

export const STOP_GROUP_IDS: readonly string[] = ["hssc", "campus", "commute"];

export const COMMUTE_SERVICE_IDS = STOP_SERVICE_IDS_BY_GROUP_ID.commute;

export const HSSC_LIVE_SCREEN = {
  isLoop: true,
  capabilities: { positionSource: "stopEvents", occupancy: false, plateNumber: false, lastBus: false, lowFloor: false },
} as const;

export const HSSC_DIRECTIONS = [
  { id: "fromCampus", labelKey: "busconfig.lineDirection.fromCampus", fromIndex: 0, toIndex: 5 },
  { id: "toCampus", labelKey: "busconfig.lineDirection.toCampus", fromIndex: 6, toIndex: 10 },
] as const;

// A direction's label wraps TOPIS's terminal name, which TOPIS has in Korean only.
export const TOWARDS_LABEL_KEY = "busconfig.lineDirection.towards";
export const TERMINAL_PLACEHOLDER = "{terminal}";

export const JONGRO_LIVE_SCREEN = { isLoop: false } as const;
