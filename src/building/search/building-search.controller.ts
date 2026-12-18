import { Controller, Get, Query } from "@nestjs/common";
import { AppError } from "../../http/app.error";
import { CacheControl } from "../../http/cache-control.decorator";
import { Lang } from "../../http/lang.decorator";
import { withMeta } from "../../http/response.interceptor";
import type { WithMeta } from "../../http/response.types";
import { ZodValidationPipe } from "../../http/zod-validation.pipe";
import type { SupportedLang } from "../../infra/types";
import { BUILDING_CACHE_CONTROL } from "../building.constants";
import { buildingSearchQuery, type BuildingSearchQuery } from "./building-search.schema";
import { BuildingSearchService } from "./building-search.service";
import type { BuildingSearchData, BuildingSearchMeta } from "./building-search.wire";

@Controller("building")
export class BuildingSearchController {
  constructor(private readonly buildingSearch: BuildingSearchService) {}

  @Get("search")
  @CacheControl(BUILDING_CACHE_CONTROL)
  async search(
    @Query(
      new ZodValidationPipe(buildingSearchQuery, "INVALID_PARAMS", {
        fieldCodes: { q: "MISSING_QUERY", campus: "INVALID_CAMPUS", skkuId: "INVALID_ID" },
      }),
    )
    query: BuildingSearchQuery,
    @Lang() lang: SupportedLang,
  ): Promise<WithMeta<BuildingSearchData, BuildingSearchMeta>> {
    if (query.skkuId === undefined) {
      const { data, meta } = await this.buildingSearch.search(query.q, query.campus, lang);
      return withMeta(data, meta);
    }
    const found = await this.buildingSearch.searchInBuilding({ skkuId: query.skkuId, keyword: query.q, campus: query.campus }, lang);
    if (!found) {
      throw new AppError("NOT_FOUND", `Building ${query.skkuId} not found`, 404);
    }
    return withMeta(found.data, found.meta);
  }
}
