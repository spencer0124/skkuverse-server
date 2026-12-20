export const DWELL_SECONDS = 15;

export const MIN_SEGMENT_SECONDS = 20;

export const TRAJECTORY_STOPS_AHEAD = 3;

export const ASSUMED_SPEED_METERS_PER_SECOND = 4;

export const MAX_FIRST_KNOT_FRACTION = 0.999;

// the Deprecation header value: an RFC 9745 date, `@` and Unix seconds.
export const REALTIME_ROUTE_DEPRECATION = "@1792594800";

export const FROZEN_JONGRO_ROUTE_IDS: readonly string[] = ["jongro02", "jongro07", "jongro08"];

export const DEPRECATED_CALL_LOG_INTERVAL_MS = 60 * 60_000;
