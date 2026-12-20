import type { LatLng } from "../../shared/lat-lng.types";
import type { NetworkIssue } from "../subway.types";

export interface SubwayStationCoordsData {
  stations: Record<string, LatLng>;
}

export type StationCoordsIssue = NetworkIssue;

export interface StationCoordsSnapshot {
  revision: number;
  coordsOf(stationId: string): LatLng | undefined;
}
