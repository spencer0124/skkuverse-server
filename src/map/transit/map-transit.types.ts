import type { MapOverlay } from "../map.wire";

export interface TransitOverlays {
  overlays: MapOverlay[];
  degraded: boolean;
}
