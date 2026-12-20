import type { BuildNo, Campus, DisplayNo, SkkuId, SpaceCd } from "../../building.types";
import type { PinnedPlace } from "../building-place.types";

export interface PlaceMapTarget { skkuId: SkkuId; spaceCd: SpaceCd | null }

export interface PlaceSheet { skkuId: SkkuId; name: string; code: DisplayNo | null; campus: Campus }

export interface PlaceDisplay { name: string; code?: string; mapTarget: PlaceMapTarget | null }

export interface CampusPrimaryPlace { campus: Campus; placeIndex: number; otherCount: number }

export interface CampusBuilding { campus: Campus; buildNo: BuildNo }

export type StoredPlace = Exclude<PinnedPlace, { kind: "space" }> | Omit<Extract<PinnedPlace, { kind: "space" }>, "buildNo">;
