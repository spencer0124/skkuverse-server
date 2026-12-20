import type { DayType, TimetableSource } from "./subway-timetable.types";

export const SERVICE_DAY_START_HOUR = 3;

export const TIMETABLE_DAY_TYPES: Readonly<Record<TimetableSource, readonly DayType[]>> = {
  korail: ["weekday", "holiday"],
  "seoul-station": ["weekday", "saturday", "holiday"],
  shinbundang: ["weekday", "holiday"],
};

// Korail's xlsx times Jongno 5-ga on Seoul Metro's section and the Seoul timetable Geumjeong on Korail's.
export const TIMETABLE_OPERATOR_BY_SOURCE: Readonly<Record<TimetableSource, string>> = { korail: "KR", "seoul-station": "S1", shinbundang: "DX" };

const HOUR_SEC = 3600;
const MINUTE_SEC = 60;

export const SERVICE_WINDOW_OPENS_SEC = 5 * HOUR_SEC;
export const SERVICE_WINDOW_CLOSES_SEC: Readonly<Record<DayType, number>> = {
  weekday: 25 * HOUR_SEC + 10 * MINUTE_SEC,
  saturday: 24 * HOUR_SEC + 30 * MINUTE_SEC,
  holiday: 24 * HOUR_SEC + 30 * MINUTE_SEC,
};

export const SUBWAY_TIMETABLES_DATASET = "subway-timetables";

export const TIMETABLES_LOG_INTERVAL_MS = 60_000;

export const MIN_VIEW_BEFORE_PLATFORM_SEC = 10 * MINUTE_SEC;

export const MAX_UNOBSERVED_RUN_SEC = 600;

export const RUN_START_PLATFORM_IDS: readonly string[] = ["DX-D1-D04", "DX-D1-4319", "DX-D1-4311", "DX-D1-4312", "S1-2-212"];

export const ADJACENT_PLATFORM_ID_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["KR-1-P157", "KR-1-1715"],
  ["KR-1-1715", "KR-1-P155"],
  ["KR-1-134", "S1-1-150"],
  ["S1-1-155", "S1-1-159"],
  ["S1-1-159", "S1-1-156"],
  ["S1-1-158", "KR-1-123"],
  ["S1-8-2809", "S1-8-2811"],
  ["S1-8-2821", "S1-8-2828"],
  ["S1-8-2828", "S1-8-2822"],
];
