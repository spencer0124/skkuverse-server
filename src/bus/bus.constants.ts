import type { JongroRoute, JongroRouteCapabilities, ServiceConfigEntry, ServiceConfigMap } from "./bus.types";

export const SEOUL_BUS_API_URL = "http://ws.bus.go.kr/api/rest"; // ws.bus.go.kr answers on HTTP only.

const JONGRO_POLL_INTERVAL_MS = 25_000;
const JONGRO_CAPABILITIES: JongroRouteCapabilities = Object.freeze({ positionSource: "gps", occupancy: true, plateNumber: true, lastBus: true, lowFloor: true });
const jongroRoute = (code: string, busRouteId: string): JongroRoute =>
  Object.freeze({ id: `jongro${code}`, code, busRouteId, capabilities: JONGRO_CAPABILITIES, isListed: true, pollIntervalMs: JONGRO_POLL_INTERVAL_MS });

export const JONGRO_ROUTES: ReadonlyArray<JongroRoute> = Object.freeze([jongroRoute("02", "100900008"), jongroRoute("07", "100900004"), jongroRoute("08", "100900005")]);

const REGIONAL_CAPABILITIES: JongroRouteCapabilities = Object.freeze({ positionSource: "gps", occupancy: false, plateNumber: true, lastBus: true, lowFloor: true });
export const REGIONAL_ROUTES: ReadonlyArray<JongroRoute> = Object.freeze([Object.freeze({ id: "gyeonggi7800", code: "7800", busRouteId: "200000150", capabilities: REGIONAL_CAPABILITIES, isListed: false, pollIntervalMs: 30_000 })]);

export const TOPIS_ROUTES: ReadonlyArray<JongroRoute> = Object.freeze([...JONGRO_ROUTES, ...REGIONAL_ROUTES]);

export const STOP_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_LETTER_PATTERN = /[a-z]/;
export const LEGACY_POLE_ID_PREFIX = "seoul-";
export const ARS_ID_PATTERN = /^\d{5}$/;

export const STOP_SERVICE_IDS_BY_GROUP_ID = {
  campus: ["campus-inja", "campus-jain"],
  commute: ["commute-jeongja", "commute-jamsil", "commute-dogok", "commute-gangnam-yangjae", "commute-gwanggyo"],
} as const;

export const HSSC_POSITION_COUNT = 11;

export const TURNAROUND_SEQ = 5;

export const ESTIMATES_MAX_AGE_S = 60;

export const MAX_NAVER_WAYPOINTS = 5;

const commuteService = (): ServiceConfigEntry => ({
  operation: "fixed-term",
  respectsKoreanHolidays: true,
  eta: { routeTypes: ["up", "down"] },
});
const campusService = (): ServiceConfigEntry => ({ operation: "continuous", usualWeekdays: [1, 2, 3, 4, 5], respectsKoreanHolidays: true, eta: { routeTypes: ["regular", "hakbu"] } });

export const SERVICE_CONFIG: ServiceConfigMap = {
  "campus-inja": campusService(),
  "campus-jain": campusService(),
  "fasttrack-inja": { operation: "fixed-term" },
  "commute-jeongja": commuteService(),
  "commute-jamsil": commuteService(),
  "commute-dogok": commuteService(),
  "commute-gangnam-yangjae": commuteService(),
  "commute-gwanggyo": commuteService(),
};
