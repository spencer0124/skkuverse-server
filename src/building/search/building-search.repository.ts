import { Injectable } from "@nestjs/common";
import type { Collection } from "mongodb";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import logger from "../../infra/logger";
import { mongoCollection } from "../../infra/mongo";
import { createLogThrottle } from "../../shared/log-throttle.util";
import { isRecord } from "../../shared/object.util";
import { parseEach } from "../../shared/zod-list.util";
import type { BuildingDoc, FacilityDoc, SpaceDoc } from "../building.document";
import { facilityDoc } from "../building.schema";
import type { BuildNo, Campus } from "../building.types";
import { BUILDING_SEARCH, SPACE_SEARCH, inBuildingSpaceSearch, rankedSearchPipeline, toRankedResult } from "./building-search.query";
import type { RankedFacet, RankedSearchResult } from "./building-search.types";

/** EVIDENCE: a full scan of spaces, ~20 ms measured, so it gets more room than a hot point read. */
const SEARCH_MAX_TIME_MS = 5000;

// WHY: a search inside a building reads its facilities on every request, so a bad row is reported hourly.
const INVALID_FACILITIES_LOG_INTERVAL_MS = 60 * 60 * 1000;

const FACILITY_FIELDS = { _id: 1, kind: 1, buildNo: 1, name: 1, category: 1, floor: 1, spaceCd: 1, keywords: 1 } as const;

// SEE: docs/decisions/0006-building-search-relevance-ranking.md ("Consequences"): no index on
// purpose, as the $or has unindexed branches and Mongo scans anyway, and what to do if spaces grows.
@Injectable()
export class BuildingSearchRepository {
  private readonly invalidFacilitiesThrottle = createLogThrottle(INVALID_FACILITIES_LOG_INTERVAL_MS);

  async searchBuildings(
    keyword: string,
    campus?: Campus,
  ): Promise<RankedSearchResult<BuildingDoc>> {
    const facets = await this.buildings()
      .aggregate<RankedFacet<BuildingDoc>>(rankedSearchPipeline(BUILDING_SEARCH, keyword, campus), {
        maxTimeMS: SEARCH_MAX_TIME_MS,
      })
      .toArray();
    return toRankedResult(facets);
  }

  /** WHY: with a `buildNo` the search covers that building's spaces alone (ADR 0025, D3). */
  async searchSpaces(
    keyword: string,
    campus?: Campus,
    buildNo?: BuildNo,
  ): Promise<RankedSearchResult<SpaceDoc>> {
    const search = buildNo === undefined ? SPACE_SEARCH : inBuildingSpaceSearch(buildNo);
    const facets = await this.spaces()
      .aggregate<RankedFacet<SpaceDoc>>(rankedSearchPipeline(search, keyword, campus), {
        maxTimeMS: SEARCH_MAX_TIME_MS,
      })
      .toArray();
    return toRankedResult(facets);
  }

  async listFacilitiesByBuildNo(buildNo: BuildNo): Promise<FacilityDoc[]> {
    const { valid: facilities, invalid } = parseEach(
      await this.facilities()
        .find({ buildNo, kind: "facility" }, { projection: FACILITY_FIELDS, maxTimeMS: HOT_READ_MAX_TIME_MS })
        .toArray(),
      facilityDoc,
      (doc, index) => (isRecord(doc) ? String(doc._id) : `#${index}`),
    );
    this.warnInvalidFacilities(buildNo, invalid);
    return facilities;
  }

  private warnInvalidFacilities(buildNo: BuildNo, invalid: readonly string[]): void {
    const ticket = invalid.length > 0 ? this.invalidFacilitiesThrottle.take(`${buildNo}:${invalid.join("|")}`) : null;
    if (!ticket) return;
    logger.warn(
      { event: "building.facilities.invalid", buildNo, count: invalid.length, invalid, suppressed: ticket.suppressed },
      "Facilities left out: they do not match the document schema",
    );
  }

  private buildings(): Collection<BuildingDoc> {
    return mongoCollection<BuildingDoc>(config.building.dbName, config.building.collections.buildings);
  }

  private spaces(): Collection<SpaceDoc> {
    return mongoCollection<SpaceDoc>(config.building.dbName, config.building.collections.spaces);
  }

  private facilities(): Collection<FacilityDoc> {
    return mongoCollection<FacilityDoc>(config.building.dbName, config.building.collections.facilities);
  }
}
