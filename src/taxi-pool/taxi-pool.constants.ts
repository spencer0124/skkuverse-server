export const TAXI_POOL_PLACES_DATASET = "taxi-pool-places";

export const TAXI_POOL_LOG_INTERVAL_MS = 60_000;

export const TAXI_POOL_CACHE_CONTROL = "public, max-age=300";

// The taxi-pool backend stores a place's id on each post, so a listed id is never renamed or reused.
export const TAXI_POOL_PLACE_ID_RE = /^[a-z0-9-]{1,40}$/;

/** Kept for the free-text choice that the app adds itself, so no listed place takes it. */
export const TAXI_POOL_APP_PLACE_ID = "other";

export const MAX_TAXI_POOL_PLACE_LABEL_CODE_POINTS = 40;
