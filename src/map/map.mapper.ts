import type { I18n } from "../infra/types";
import type { OverlayGeometry } from "../shared/geojson.types";
import { toWirePolygon } from "../shared/ring-winding.util";
import type { MarkerPresentation, OverlayBase } from "./map.types";
import type { I18nText, MapOverlay } from "./map.wire";

export function toI18nText(text: I18n): I18nText {
  const ko = text.ko || text.en || text.zh || "";
  return { ko, en: text.en || ko, ...(text.zh ? { zh: text.zh } : {}) };
}

export function toOverlay(base: OverlayBase, geometry: OverlayGeometry, marker: MarkerPresentation): MapOverlay {
  if (geometry.type === "Polygon") return { ...base, kind: "polygon", geometry: toWirePolygon(geometry) };
  if (geometry.type === "LineString") return { ...base, kind: "path", geometry };
  return { ...base, kind: "marker", geometry, pinPriority: marker.pinPriority, locationAccuracy: marker.locationAccuracy };
}
