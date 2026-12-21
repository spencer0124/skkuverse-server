import type { LayerSpec, PolygonLayerStyle } from "./map.types";

export const EVENT_CACHE_TTL_MS = 5_000;

export const EVENT_STALE_WINDOW_MS = 10 * 60_000;

const CAMPUS_OVERLAYS_ENDPOINT = "/map/overlays/campus";
const TRANSIT_OVERLAYS_ENDPOINT = "/map/overlays/transit";

const ROUTE_LINE_LAYER = { defaultVisibleWhen: { kind: "never" }, userConfigurable: true, endpoint: TRANSIT_OVERLAYS_ENDPOINT, chipGroupId: null, style: { color: "4CAF50", width: 5, outlineWidth: 1.5, outlineColor: "1B5E20", minZoom: 12 }, tabs: ["transit"] } as const;

const MAP_AND_TRANSIT_TABS = ["map", "transit"] as const;

const CAMPUS_SHAPE_STYLE = { fillOpacity: 0.12, outlineWidth: 1.5, minZoom: 16 } as const satisfies PolygonLayerStyle;

export const LOCATION_ACCURACIES = ["exact", "area"] as const;

export const PLACE_KINDS = ["pub", "booth", "promo", "foodTruck", "goods", "facility", "stage", "etc"] as const;

export const BASE_LAYERS = [
  {
    id: "building_numbers",
    markerStyle: "numberCircle",
    label: { ko: "건물번호", en: "Building Numbers", zh: "建筑编号" },
    defaultVisibleWhen: { kind: "always" },
    userConfigurable: true,
    endpoint: CAMPUS_OVERLAYS_ENDPOINT,
    chipGroupId: null,
    style: { size: 16, minZoom: 15.3 },
    tabs: MAP_AND_TRANSIT_TABS,
  },
  {
    id: "building_labels",
    markerStyle: "textLabel",
    label: { ko: "건물이름", en: "Building Names", zh: "建筑名称" },
    defaultVisibleWhen: { kind: "always" },
    userConfigurable: true,
    endpoint: CAMPUS_OVERLAYS_ENDPOINT,
    chipGroupId: null,
    style: { captionTextSize: 7, zIndex: 100000, minZoom: 14.8 },
    tabs: MAP_AND_TRANSIT_TABS,
  },
  {
    id: "campus_geometry",
    label: { ko: "건물 외곽", en: "Building Outlines", zh: "建筑轮廓" },
    defaultVisibleWhen: { kind: "never" },
    userConfigurable: false,
    endpoint: CAMPUS_OVERLAYS_ENDPOINT,
    chipGroupId: null,
    style: CAMPUS_SHAPE_STYLE,
    tabs: MAP_AND_TRANSIT_TABS,
  },
  { id: "jongro02_route", label: { ko: "종로02 노선", en: "Jongno 02 Route", zh: "钟路02路线" }, ...ROUTE_LINE_LAYER },
  { id: "jongro08_route", label: { ko: "종로08 노선", en: "Jongno 08 Route", zh: "钟路08路线" }, ...ROUTE_LINE_LAYER },
  { id: "jongro07_route", label: { ko: "종로07 노선", en: "Jongno 07 Route", zh: "钟路07路线" }, ...ROUTE_LINE_LAYER },
  { id: "hssc_route", label: { ko: "인사캠 셔틀버스 노선", en: "HSSC Shuttle Bus Route", zh: "人文校区班车路线" }, ...ROUTE_LINE_LAYER, style: { ...ROUTE_LINE_LAYER.style, color: "003626", outlineColor: "FFFFFF" } },
] as const satisfies readonly LayerSpec[];

export const EVENT_CACHE_CONTROL = "public, max-age=60";
