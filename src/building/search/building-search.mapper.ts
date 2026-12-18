import type { SupportedLang } from "../../infra/types";
import { FACILITY_KINDS } from "../building.constants";
import type { BuildingDoc, FacilityDoc, SpaceDoc } from "../building.document";
import { campusLabel, toBuildingCard, withEnFallback } from "../building.mapper";
import { hasBuildNo, toDisplayNo, toFacilityKind } from "../building.rules";
import type { BuildNo, SkkuId } from "../building.types";
import { BUILDING_SEARCH_LIMIT, SPACE_SEARCH_LIMIT, isFacilityHit } from "./building-search.rules";
import type { BuildingSearch, RankedSearchResult, SearchLimit, SpaceGroup } from "./building-search.types";
import type { FacilityHit } from "./building-search.wire";

/** WHY: groups keep first-seen order, so the relevance ranking survives grouping. */
function groupSpacesByBuilding(
  spaces: readonly SpaceDoc[],
  skkuIdByBuildNo: ReadonlyMap<BuildNo, SkkuId>,
  lang: SupportedLang,
): SpaceGroup[] {
  const spaceGroupByBuildNo = new Map<string, SpaceGroup>();
  for (const spaceDoc of spaces) {
    const space = {
      ...spaceDoc,
      name: withEnFallback(spaceDoc.name),
      buildingName: withEnFallback(spaceDoc.buildingName),
      floor: withEnFallback(spaceDoc.floor),
    };
    let group = spaceGroupByBuildNo.get(space.buildNo);
    if (!group) {
      group = {
        skkuId: skkuIdByBuildNo.get(space.buildNo) || null,
        buildNo: space.buildNo,
        displayNo: toDisplayNo(space.buildNo, space.campus),
        campus: space.campus,
        campusLabel: campusLabel(space.campus, lang),
        buildingName: space.buildingName,
        items: [],
      };
      spaceGroupByBuildNo.set(space.buildNo, group);
    }
    group.items.push({ spaceCd: space.spaceCd, name: space.name, floor: space.floor });
  }
  return [...spaceGroupByBuildNo.values()];
}

interface RankedSearch {
  keyword: string;
  buildings: RankedSearchResult<BuildingDoc>;
  spaces: RankedSearchResult<SpaceDoc>;
  /** WHY: only a search inside one building names its facilities. */
  facilities?: readonly FacilityDoc[];
}

function compareKo(text: string, other: string): number {
  return text.localeCompare(other, "ko", { numeric: true });
}

/** WHY: a PC room (`toFacilityKind` is null) and a row with no floor have no place on a floor, so a hit leaves them out. */
function toFacilityHits(facilities: readonly FacilityDoc[], keyword: string): FacilityHit[] {
  const hits = facilities.flatMap((facility): FacilityHit[] => {
    const kind = toFacilityKind(facility);
    if (!kind || !facility.floor || !isFacilityHit(keyword, facility, kind.label)) return [];
    return [
      {
        id: facility._id,
        kind: kind.kind,
        label: withEnFallback(kind.label),
        name: withEnFallback(facility.name),
        floor: withEnFallback(facility.floor),
        spaceCd: facility.spaceCd,
      },
    ];
  });
  return hits.sort(
    (hit, other) =>
      FACILITY_KINDS.indexOf(hit.kind) - FACILITY_KINDS.indexOf(other.kind) ||
      compareKo(hit.floor.ko, other.floor.ko) ||
      compareKo(hit.name.ko, other.name.ko) ||
      hit.id.localeCompare(other.id),
  );
}

function toSkkuIdByBuildNo(allBuildings: readonly BuildingDoc[]): Map<BuildNo, SkkuId> {
  return new Map(allBuildings.filter(hasBuildNo).map((building) => [building.buildNo, building._id]));
}

function toSearchLimit(limit: number, result: RankedSearchResult<unknown>): SearchLimit {
  return { limit, total: result.total, truncated: result.truncated };
}

function toBuildingSearch(
  { keyword, buildings: buildingResult, spaces: spaceResult, facilities = [] }: RankedSearch,
  allBuildings: readonly BuildingDoc[],
  lang: SupportedLang,
): BuildingSearch {
  const facilityHits = toFacilityHits(facilities, keyword);
  return {
    data: {
      buildings: buildingResult.items.map((b) => toBuildingCard(b, lang)),
      spaces: groupSpacesByBuilding(spaceResult.items, toSkkuIdByBuildNo(allBuildings), lang),
      facilities: facilityHits,
    },
    meta: {
      keyword,
      buildingCount: buildingResult.items.length,
      spaceCount: spaceResult.items.length,
      facilityCount: facilityHits.length,
      counts: { building: buildingResult.counts, space: spaceResult.counts },
      // CONTRACT(skkuverse-app): skkuverse-app/packages/shared/src/building/parser.ts ignores
      // unknown meta keys, so meta can grow.
      limits: {
        building: toSearchLimit(BUILDING_SEARCH_LIMIT, buildingResult),
        space: toSearchLimit(SPACE_SEARCH_LIMIT, spaceResult),
      },
    },
  };
}

export { toBuildingSearch };
