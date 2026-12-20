// RFC 7946 §3.1.1 orders a position `[lng, lat]`.
export type Position = [lng: number, lat: number];

// RFC 7946 §3.1.6: rings are closed and wound.
export type LinearRing = Position[];

export interface GeoJsonPoint {
  type: "Point";
  coordinates: Position;
}

export interface GeoJsonLineString {
  type: "LineString";
  coordinates: Position[];
}

export interface GeoJsonPolygon {
  type: "Polygon";
  // RFC 7946 §3.1.6: the first ring is the exterior, the rest are holes.
  coordinates: LinearRing[];
}

export type OverlayGeometry = GeoJsonPoint | GeoJsonLineString | GeoJsonPolygon;
