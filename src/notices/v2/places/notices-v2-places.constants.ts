// WHY: names are Korean only, but the envelope carries the request's `lang`, so no shared cache may store it.
export const NOTICE_PLACES_CACHE_CONTROL = "private, max-age=300";

// WHY: the response's max-age; a schedule the crawler stores reaches the day map within it.
export const PLACED_NOTICES_TTL_MS = 5 * 60_000;

export const PLACED_NOTICES_STALE_WINDOW_MS = 60 * 60_000;

// WHY: every reload parses the same documents, so a bad set is reported hourly, not every TTL.
export const INVALID_NOTICES_LOG_INTERVAL_MS = 60 * 60_000;

export const MAX_LOGGED_INVALID_NOTICES = 10;

// WHY: a month of days browsed within one read; the oldest answer goes first.
export const MAX_ANSWERED_DAYS = 31;
