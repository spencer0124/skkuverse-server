import type { StringPath } from "../../shared/string-path.types";
import type { BilingualText, BuildNo, Campus, DisplayNo, SkkuId, SpaceCd } from "../building.types";
import type { BuildingSearchData, BuildingSearchMeta } from "./building-search.wire";

export type TierMode = "exact" | "prefix" | "substring";

export interface RelevanceTier<TDoc> {
  /** WHY: higher wins; spaced by 10 so a tier can be inserted between two. */
  readonly score: number;
  readonly paths: readonly StringPath<TDoc>[];
  readonly mode: TierMode;
}

export type RankedFacet<T> = {
  strong: T[];
  weak: T[];
  counts: Array<{ _id: Campus | null; n: number }>;
  total: Array<{ n: number }>;
};

export interface RankedSearchResult<T> {
  items: T[];
  /** WHY: campus-agnostic, unlike `total`: the app's campus toggle shows both campuses. */
  counts: SearchCounts;
  total: number;
  truncated: boolean;
}

export interface SpaceGroupItem {
  spaceCd: SpaceCd | null;
  name: BilingualText;
  floor: BilingualText;
}

export interface SpaceGroup {
  skkuId: SkkuId | null;
  buildNo: BuildNo;
  displayNo: DisplayNo | null;
  campus: Campus;
  campusLabel: string;
  buildingName: BilingualText | undefined;
  items: SpaceGroupItem[];
}

export type SearchCounts = Record<Campus, number> & { total: number };

export interface SearchLimit {
  limit: number;
  total: number;
  truncated: boolean;
}

/** WHY: a search inside one building (ADR 0025, D3): `skkuId` names the building, and `keyword` and `campus` are the global search's. */
export interface InBuildingSearch {
  skkuId: SkkuId;
  keyword: string;
  campus: Campus | undefined;
}

/** WHY: the mapper's output; the controller sends `data` and adds `meta` through `withMeta`. */
export interface BuildingSearch {
  data: BuildingSearchData;
  meta: BuildingSearchMeta;
}
