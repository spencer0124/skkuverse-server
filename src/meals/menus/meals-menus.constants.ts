export const MEAL_CODES = ["B", "L", "D", "S", "R"] as const;

export const PARSE_STATUSES = ["ok", "partial", "raw", "closed", "junk"] as const;

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export const DAILY_MEALS_CACHE_CONTROL = "public, max-age=300, s-maxage=600";

export const MENU_CACHE_TTL_MS = 60_000;

export const MAX_CACHED_MENU_DATES = 64;
