import type { Campus } from "../building/building.types";
import type { I18n } from "../infra/types";
import type { OverlayGeometry } from "../shared/geojson.types";
import type { LinkActionType } from "../shared/link-action.wire";
import type { PLACE_KINDS } from "./map.constants";

export interface PlaceAction {
  id: string;
  label: I18n;
  actionType: LinkActionType | "content";
  actionValue: string;
  style?: "primary" | "secondary";
}

export interface OpeningWindow {
  startAt: Date;
  endAt: Date | null;
  label?: I18n | null;
}

type PlaceBlockDoc =
  | { type: "text"; id: string; title: I18n | null; body: I18n }
  | { type: "list"; id: string; title: I18n | null; items: Array<{ emoji: string | null; title: I18n; description: I18n | null }> }
  | { type: "table"; id: string; title: I18n | null; rows: Array<{ label: I18n; value: I18n }> }
  | { type: "image"; id: string; title: I18n | null; url: string; caption: I18n | null }
  | { type: "notice"; id: string; title: I18n | null; items: I18n[] };

type PlaceDetailActionDoc =
  | { type: "instagram"; id: string; label: I18n; profileUrl: string; postUrl: string | null }
  | { type: "link"; id: string; label: I18n; url: string };

export interface PlaceDetailDoc {
  kind: (typeof PLACE_KINDS)[number];
  org: I18n | null;
  isUnion: boolean;
  locationLabel: I18n | null;
  actions: PlaceDetailActionDoc[];
  blocks: PlaceBlockDoc[];
}

export interface MapPlaceDoc {
  _id: string;
  layerSetId: string;
  campus: Campus;
  category: string;
  location: OverlayGeometry;
  title: I18n;
  subtitle?: I18n | null;
  hours: OpeningWindow[];
  fields: Array<{ label: I18n; value: I18n }>;
  actions: PlaceAction[];
  order: number;
  facets?: Record<string, string[]>;
  orderByOption?: Record<string, number>;
  detail?: PlaceDetailDoc | null;
  updatedAt: Date;
}

export interface ActivationDoc {
  _id: string;
  activeFrom: Date | null;
  activeUntil: Date | null;
  enabled: boolean;
  updatedAt: Date;
}

export type OverlayPlaceDoc = Pick<
  MapPlaceDoc,
  "_id" | "campus" | "category" | "location" | "title" | "subtitle" | "hours" | "fields" | "actions" | "order" | "facets" | "orderByOption"
>;

export type SheetPlaceDoc = Pick<MapPlaceDoc, "_id" | "category" | "location" | "title" | "hours"> & {
  fields: unknown[];
  actions: unknown[];
  detail?: unknown;
};

export type LiveActivation = Pick<ActivationDoc, "_id" | "activeUntil">;
