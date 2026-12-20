import type { Position } from "../../shared/geojson.types";

export interface RoutePathStation {
  topisId: string;
  arsId: string;
  stationName: string;
  sequence: number;
  lng: number;
  lat: number;
  isTurnaround: boolean;
  /** getStaionByRoute's `direction`, the terminal the bus heads to; null when TOPIS sent none. */
  direction?: string | null;
}

export interface JongroRoutePathDocument {
  _id: string;
  busRouteId: string;
  /** getRoutePath's points in `no` order, as [lng, lat]; a loop does not end on its first point. */
  path: Position[];
  stations: RoutePathStation[];
  pathVersion: string;
  syncedAt: Date;
}
