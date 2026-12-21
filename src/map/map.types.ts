import type { I18n } from "../infra/types";
import type { LinkActionType } from "../shared/link-action.wire";
import type { BASE_LAYERS } from "./map.constants";
import type { MapOverlay } from "./map.wire";

export interface CameraMotion {
  zoom: number;
  tilt: number;
  bearing: number;
  durationMs: number;
}

export interface MapCamera extends CameraMotion {
  lat: number;
  lng: number;
}

export interface DailyWindow {
  start: string;
  end: string;
}

export type LayerVisibility =
  | { kind: "always" }
  | { kind: "never" }
  | { kind: "scheduled"; windows: [DailyWindow, ...DailyWindow[]] };

export type MapTab = "map" | "transit";

interface LayerStyleBase
  extends Partial<Record<"outlineWidth" | "minZoom" | "maxZoom" | "width" | "height" | "size" | "captionTextSize" | "zIndex", number>> {
  color?: string;
  outlineColor?: string;
}

export interface PolygonLayerStyle extends LayerStyleBase {
  fillOpacity: number;
  outlineWidth: number;
}

interface UnfilledLayerStyle extends LayerStyleBase {
  fillOpacity?: never;
}

export type MapLayerStyle = PolygonLayerStyle | UnfilledLayerStyle;

export interface LayerSpec {
  id: string;
  markerStyle?: string;
  label: I18n;
  defaultVisibleWhen: LayerVisibility;
  userConfigurable: boolean;
  endpoint: string;
  chipGroupId: string | null;
  style?: MapLayerStyle;
  tabs?: readonly MapTab[];
}

export type MapChipActionSpec =
  | { kind: "webview"; url: string }
  | { kind: "focus"; camera: MapCamera; layerIds: readonly string[] }
  | { kind: "link"; actionType: LinkActionType; actionValue: string }
  | { kind: "layers"; layerIds: readonly string[]; camera: MapCamera | null };

export type OverlayBase = Omit<Extract<MapOverlay, { kind: "polygon" }>, "kind" | "geometry">;
export type MarkerPresentation = Pick<Extract<MapOverlay, { kind: "marker" }>, "pinPriority" | "locationAccuracy">;

export type BaseLayerId = (typeof BASE_LAYERS)[number]["id"];
