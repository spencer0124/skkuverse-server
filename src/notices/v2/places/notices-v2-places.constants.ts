export const NOTICE_PLACES_CACHE_CONTROL = "private, max-age=300";

export const PLACED_NOTICES_TTL_MS = 5 * 60_000;

export const PLACED_NOTICES_STALE_WINDOW_MS = 60 * 60_000;

export const INVALID_NOTICES_LOG_INTERVAL_MS = 60 * 60_000;

export const MAX_LOGGED_INVALID_NOTICES = 10;

export const MAX_WINDOW_DAYS = 7;

export const MAX_ANSWERED_WINDOWS = 31;

// docs/decisions/0024-places-same-event-fold.md
export const MIN_SAME_EVENT_TITLE_SIMILARITY = 0.2;
