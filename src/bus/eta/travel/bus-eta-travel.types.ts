import type { Position } from "../../../shared/geojson.types";
import type { LatLng } from "../../../shared/lat-lng.types";

export interface NaverDirectionsGuide {
  pointIndex: number;
  type: number;
  instructions?: string;
  distance: number;
  duration: number;
}

export interface NaverDirectionsResponse {
  code: number;
  message: string;
  route?: {
    traoptimal?: Array<{
      summary: { duration: number; distance: number; [k: string]: unknown };
      path: Position[];
      guide: NaverDirectionsGuide[];
      [k: string]: unknown;
    }>;
    [k: string]: unknown;
  };
}

export interface NaverCredentials {
  keyId: string;
  key: string;
}

export type RoutePoint = { at: LatLng; kind: "stop" | "via" };

export interface RouteTimes {
  stopOffsetsSec: number[];
  legsSec: number[];
}

export interface CorridorRoute {
  stopOffsetsSec: number[];
  corridorCarSec: number;
}
