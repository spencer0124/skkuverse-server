import type { BuildingDoc, CampusShapeDoc } from "../../building/building.document";
import { toOverlay } from "../map.mapper";
import type { MarkerPresentation, OverlayBase } from "../map.types";
import type { MapOverlay } from "../map.wire";
import { FALLBACK_MARKERS, LAYER_LABELS, LAYER_NUMBERS } from "./map-campus.constants";
import { hasFinitePosition } from "./map-campus.rules";

type CampusBuilding = Pick<BuildingDoc, "_id" | "name" | "displayNo" | "location" | "campus">;
type MarkerBase = Omit<Extract<MapOverlay, { kind: "marker" }>, "layerId" | "text">;

const CAMPUS_MARKER: MarkerPresentation = { pinPriority: 0, locationAccuracy: "exact" };

const noEventFields = (): Pick<MarkerBase, "hours" | "subtitle" | "fields" | "actions" | "order" | "facets" | "orderByOption"> => ({
  hours: [],
  subtitle: null,
  fields: [],
  actions: [],
  order: 0,
  facets: {},
  orderByOption: {},
});

export function toFallbackOverlays(): MapOverlay[] {
  return FALLBACK_MARKERS.flatMap((marker) => {
    const base: MarkerBase = {
      kind: "marker",
      id: marker.id,
      campus: marker.campus,
      geometry: { type: "Point", coordinates: [marker.lng, marker.lat] },
      ...noEventFields(),
      ...CAMPUS_MARKER,
      tap: null,
    };
    return [
      { ...base, layerId: LAYER_NUMBERS, text: { ko: marker.code, en: marker.code } },
      { ...base, layerId: LAYER_LABELS, text: { ko: marker.name, en: marker.name } },
    ];
  });
}

function toBuildingOverlays(building: CampusBuilding): MapOverlay[] {
  const [lng, lat] = building.location.coordinates;
  const base: MarkerBase = {
    kind: "marker",
    id: String(building._id),
    campus: building.campus,
    geometry: { type: "Point", coordinates: [lng, lat] },
    ...noEventFields(),
    ...CAMPUS_MARKER,
    tap: { kind: "skku_building", placeId: String(building._id) },
  };
  const names = building.name.ko ? [{ ...base, layerId: LAYER_LABELS, text: { ko: building.name.ko, en: building.name.en || building.name.ko } }] : [];
  const numbers = building.displayNo ? [{ ...base, layerId: LAYER_NUMBERS, text: { ko: building.displayNo, en: building.displayNo } }] : [];
  return [...numbers, ...names];
}

export function toCampusBuildingOverlays(buildings: readonly CampusBuilding[]): MapOverlay[] {
  return buildings.filter((b) => hasFinitePosition(b.location.coordinates)).flatMap(toBuildingOverlays);
}

function toShapeBase(shape: CampusShapeDoc): OverlayBase {
  const { hours, fields, actions, facets, orderByOption } = noEventFields();
  return {
    id: shape._id,
    layerId: shape.layerId,
    campus: shape.campus,
    text: { ko: shape.title.ko, en: shape.title.en || shape.title.ko },
    subtitle: shape.subtitle ? { ko: shape.subtitle.ko, en: shape.subtitle.en || shape.subtitle.ko } : null,
    hours,
    fields,
    actions,
    order: shape.order,
    facets,
    orderByOption,
    tap: shape.skkuId === null ? null : { kind: "skku_building", placeId: String(shape.skkuId) },
  };
}

export function toShapeOverlay(shape: CampusShapeDoc): MapOverlay {
  return toOverlay(toShapeBase(shape), shape.geometry, CAMPUS_MARKER);
}
