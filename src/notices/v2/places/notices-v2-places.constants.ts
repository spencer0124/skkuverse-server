// WHY: names are Korean only, but the envelope carries the request's `lang`, so no shared cache may store it.
export const NOTICE_PLACES_CACHE_CONTROL = "private, max-age=300";

// WHY: the response's max-age; a schedule the crawler stores reaches the day map within it.
export const PLACED_NOTICES_TTL_MS = 5 * 60_000;

export const PLACED_NOTICES_STALE_WINDOW_MS = 60 * 60_000;

// WHY: every reload parses the same documents, so a bad set is reported hourly, not every TTL.
export const INVALID_NOTICES_LOG_INTERVAL_MS = 60 * 60_000;

export const MAX_LOGGED_INVALID_NOTICES = 10;

// WHY: the map shows a week; a longer window is refused, so one answer stays small.
export const MAX_WINDOW_DAYS = 7;

// WHY: a month of windows browsed within one read; the oldest answer goes first.
export const MAX_ANSWERED_WINDOWS = 31;

// SEE: docs/decisions/0024-places-same-event-fold.md ("D4. The evidence for the rule")
export const MIN_SAME_EVENT_TITLE_SIMILARITY = 0.2;
