import type { CameraMotion } from "../map.types";

export const LOOKUP_FAILED_LOG_INTERVAL_MS = 60_000;

const CAMPUS_RADIUS_M = 1000;

export const CAMPUS_ENTRIES = [
  {
    id: "hssc",
    labelKey: "map.campus.hssc.label",
    centerLat: 37.587241,
    centerLng: 126.992858,
    defaultZoom: 15.8,
    defaultTilt: 0,
    defaultBearing: 0,
    radiusM: CAMPUS_RADIUS_M,
  },
  {
    id: "nsc",
    labelKey: "map.campus.nsc.label",
    centerLat: 37.29358,
    centerLng: 126.974942,
    defaultZoom: 15.8,
    defaultTilt: 0,
    defaultBearing: 6,
    radiusM: CAMPUS_RADIUS_M,
  },
] as const;

export const MARKER_FOCUS: CameraMotion = { zoom: 17.5, tilt: 0, bearing: 0, durationMs: 500 };

export const CAMPUS_FOCUS_DURATION_MS = 500;
