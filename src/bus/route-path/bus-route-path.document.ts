import type { Position } from "../../shared/geojson.types";

export interface RoutePathStation {
  topisId: string;
  arsId: string;
  stationName: string;
  sequence: number;
  lng: number;
  lat: number;
  isTurnaround: boolean;
  direction?: string | null;
}

export interface JongroRoutePathDocument {
  _id: string;
  busRouteId: string;
  path: Position[];
  stations: RoutePathStation[];
  pathVersion: string;
  syncedAt: Date;
}
