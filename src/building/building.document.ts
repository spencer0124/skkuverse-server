import type { ObjectId } from "mongodb";
import type { OverlayGeometry } from "../shared/geojson.types";
import type { BUILDING_TYPES } from "./building.constants";
import type { BilingualText, BuildNo, Campus, DisplayNo, SkkuId, SpaceCd } from "./building.types";

/** GeoJSON order, [lng, lat]: the 2dsphere index reads the first as longitude. */
export interface GeoPoint {
  type: "Point";
  coordinates: [number, number];
}

export interface BuildingImage {
  url: string | null;
  filename: string | null;
}

export interface BuildingSyncStamps {
  listAt?: Date;
  detailAt?: Date | null;
  detailError?: string | null;
}

export type SpaceSource = "buildInfo" | "spaceList";

export type ElevatorStatus = "arrival" | "arrival_button" | "none" | "not_operating" | (string & {});

export interface BarrierFreeSection {
  label: string | null;
  ramp: { available: boolean; note: string | null } | null;
  toilet: { raw: string; count: number | null } | null;
  elevator: {
    raw: string;
    total: number | null;
    accessible: number | null;
  } | null;
  elevatorStatus: ElevatorStatus | null;
  parking: number | null;
}

/** SKKU writes a barrier-free block into description.ko, one section per wing label (wing A, wing B) or one. */
export interface AccessibilityDetail {
  sections: BarrierFreeSection[];
  parseError?: string;
}

export interface BuildingAttachment {
  id: number;
  url: string | null;
  filename: string | null;
  alt: string;
}

export interface BuildingDoc {
  _id: SkkuId;
  buildNo: BuildNo | null;
  displayNo: DisplayNo | null;
  type: (typeof BUILDING_TYPES)[number];
  campus: Campus;
  name: BilingualText;
  description: BilingualText;
  location: GeoPoint;
  image: BuildingImage;
  attachments?: BuildingAttachment[];
  accessibility: {
    elevator: boolean;
    toilet: boolean;
    detail: AccessibilityDetail | null;
  };
  enrichVersion?: number;
  skkuCreatedAt: string | null;
  skkuUpdatedAt: string | null;
  sync?: BuildingSyncStamps;
  updatedAt?: Date;
  extensions?: Record<string, unknown>;
}

export interface SpaceDoc {
  _id?: ObjectId;
  spaceCd: SpaceCd | null;
  buildNo: BuildNo;
  campus: Campus;
  floor: BilingualText;
  name: BilingualText;
  buildingName?: BilingualText;
  conspaceCd: string | null;
  sources?: SpaceSource[];
  syncedAt?: Date;
}

export interface CafeteriaDoc {
  /** the registry's `conspaceCd`, also the cafeteria id on SKKU's menu page. */
  _id: string;
  kind: "cafeteria";
  campus: Campus;
  name: BilingualText;
  buildNo: BuildNo;
  buildingName: BilingualText;
  floor: BilingualText | null;
  floorCode: string | null;
  spaceCd: SpaceCd | null;
  location: GeoPoint | null;
  syncedAt: Date;
}

export interface FacilityDoc {
  _id: string;
  kind: "facility";
  buildNo: BuildNo | null;
  name: BilingualText;
  category: BilingualText;
  floor: BilingualText | null;
  spaceCd: SpaceCd | null;
  keywords: string[];
}

export interface ConnectionDoc {
  _id?: ObjectId;
  campus: Campus;
  a: ConnectionEnd;
  b: ConnectionEnd;
}

export interface ConnectionEnd {
  skkuId: SkkuId;
  floor: BilingualText;
}

export interface CampusShapeDoc {
  _id: string;
  campus: Campus;
  layerId: string;
  geometry: OverlayGeometry;
  title: BilingualText;
  subtitle?: BilingualText | null;
  skkuId: SkkuId | null;
  order: number;
}
