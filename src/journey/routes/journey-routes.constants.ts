export const JOURNEY_ROUTES_CACHE_CONTROL = "private, max-age=15";

export const PLAN_CACHE_TTL_MS = 5_000;

export const PLAN_HORIZON_MS = 3 * 60 * 60_000;

export const PLAN_DAY_MS = 24 * 60 * 60_000;

export const MAX_LATER_CALLS = 2;

export const MAX_UPCOMING_CALLS = 2;

export const SERVICE_DAY_START_MS = 3 * 60 * 60_000;

export const PLAN_LOG_INTERVAL_MS = 60_000;

export const TIGHT_TRANSFER_SEC = 120;

export const ESTIMATE_UNCERTAINTY_SEC = 150;

export const WARNING_MESSAGES = {
  tightTransfer: { ko: "{place}에서 갈아탈 시간이 빠듯해요", en: "Tight transfer at {place}", zh: "在{place}换乘时间紧张" },
  connectionAtRisk: { ko: "{place}에서 갈아탈 차를 놓칠 수 있어요", en: "You may miss the connection at {place}", zh: "在{place}可能赶不上换乘" },
} as const;

export const LEG_LABELS = {
  walk: { ko: "도보", en: "Walk", zh: "步行" },
  transfer: { ko: "환승", en: "Transfer", zh: "换乘" },
} as const;
