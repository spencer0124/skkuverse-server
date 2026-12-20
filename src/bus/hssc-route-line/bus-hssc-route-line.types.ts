import type { Position } from "../../shared/geojson.types";

export interface HsscRouteLineData {
  path: Position[];
}

export interface HsscRouteLineIssue {
  path: Array<string | number>;
  message: string;
}

export interface HsscRouteLine {
  revision: number;
  path: Position[];
}
