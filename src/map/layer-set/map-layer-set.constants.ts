import type { MapLayerStyle } from "../map.types";
import type { MapChipSpec } from "./map-layer-set.types";

export const MAP_LAYER_SETS_DATASET = "map-layer-sets";

export const MAP_LAYER_SETS_LOG_INTERVAL_MS = 60_000;

export const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const EXPLICIT_OFFSET_RE = /(Z|[+-]\d{2}:\d{2})$/;

export const BASE_CHIPS: readonly MapChipSpec[] = [
  {
    id: "building_map", emoji: "🏢", label: { ko: "건물지도", en: "Building Map", zh: "建筑地图" },
    action: { kind: "link", actionType: "route", actionValue: "/map/hssc" }, isReset: false, list: null, tabs: ["map", "transit"],
  },
  {
    id: "building_code", emoji: "🔢", label: { ko: "건물코드", en: "Building Code", zh: "建筑编号" },
    action: { kind: "link", actionType: "route", actionValue: "/search" }, isReset: false, list: null, tabs: [],
  },
  {
    id: "lost_found", emoji: "🧳", label: { ko: "분실물", en: "Lost & Found", zh: "失物招领" },
    action: { kind: "link", actionType: "webview", actionValue: "/skku/lostandfound" }, isReset: false, list: null, tabs: ["map", "transit"],
  },
  {
    id: "inquiry", emoji: "💬", label: { ko: "문의하기", en: "Inquiry", zh: "咨询" },
    action: { kind: "link", actionType: "external", actionValue: "https://pf.kakao.com/_cjxexdG/chat" }, isReset: false, list: null, tabs: ["map", "transit"],
  },
];

export const EVENT_OVERLAYS_ENDPOINT = "/map/overlays/event";

export const EVENT_LAYER_STYLE = { width: 22, height: 30, captionTextSize: 9 } as const satisfies MapLayerStyle;

// a polygon without fillOpacity is opaque black.
export const EVENT_SHAPE_STYLE = { fillOpacity: 0.18, outlineWidth: 0 } as const satisfies MapLayerStyle;
