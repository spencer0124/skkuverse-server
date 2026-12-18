import { Injectable } from "@nestjs/common";
import type { SupportedLang } from "../../infra/types";
import { BuildingRepository } from "../building.repository";
import { hasBuildNo } from "../building.rules";
import type { Campus } from "../building.types";
import { toBuildingSearch } from "./building-search.mapper";
import { BuildingSearchRepository } from "./building-search.repository";
import type { BuildingSearch, InBuildingSearch, RankedSearchResult } from "./building-search.types";

/** WHY: a search inside one building lists no building, and a building with no buildNo holds no space. */
const NO_RANKED_ROWS: RankedSearchResult<never> = { items: [], counts: { hssc: 0, nsc: 0, total: 0 }, total: 0, truncated: false };

@Injectable()
export class BuildingSearchService {
  constructor(
    private readonly repository: BuildingSearchRepository,
    private readonly buildings: BuildingRepository,
  ) {}

  async search(keyword: string, campus: Campus | undefined, lang: SupportedLang): Promise<BuildingSearch> {
    const [buildings, spaces, allBuildings] = await Promise.all([
      this.repository.searchBuildings(keyword, campus),
      this.repository.searchSpaces(keyword, campus),
      this.buildings.listBuildings(),
    ]);
    return toBuildingSearch({ keyword, buildings, spaces }, allBuildings, lang);
  }

  /** WHY: null when no building has `skkuId`, as the detail route's 404; the cached list resolves it, so a miss costs no query. */
  async searchInBuilding({ skkuId, keyword, campus }: InBuildingSearch, lang: SupportedLang): Promise<BuildingSearch | null> {
    const allBuildings = await this.buildings.listBuildings();
    const building = allBuildings.find((candidate) => candidate._id === skkuId);
    if (!building) return null;
    if (!hasBuildNo(building)) {
      return toBuildingSearch({ keyword, buildings: NO_RANKED_ROWS, spaces: NO_RANKED_ROWS }, allBuildings, lang);
    }
    const isInCampus = !campus || campus === building.campus;
    const [spaces, facilities] = await Promise.all([
      this.repository.searchSpaces(keyword, campus, building.buildNo),
      isInCampus ? this.repository.listFacilitiesByBuildNo(building.buildNo) : [],
    ]);
    return toBuildingSearch({ keyword, buildings: NO_RANKED_ROWS, spaces, facilities }, allBuildings, lang);
  }
}
