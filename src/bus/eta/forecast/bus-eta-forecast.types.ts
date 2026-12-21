import type { GeoJsonLineString, GeoJsonPoint, Position } from "../../../shared/geojson.types";

export interface TmapFeature {
  type: "Feature";
  geometry: GeoJsonPoint | GeoJsonLineString;
  properties: {
    index?: number;
    pointType?: string;
    time?: number;
    totalTime?: number;
    [k: string]: unknown;
  };
}

export interface TmapPredictionResponse {
  type: string;
  features?: TmapFeature[];
}

export interface TmapCall {
  appKey: string;
  retryDelayMs?: number;
}

export interface FeatureMarks {
  offsets: number[];
  marks: Position[];
  waypoints: number;
  ended: boolean;
}
