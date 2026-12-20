import type { MapOverlay } from "../map.wire";

export interface CampusOverlays {
  overlays: MapOverlay[];
  degraded: boolean;
}
