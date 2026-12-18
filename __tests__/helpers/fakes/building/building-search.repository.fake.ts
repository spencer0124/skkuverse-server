/**
 * BuildingSearchRepository with seeded ranked results. Ranking and keyword
 * matching are MongoDB's ($facet over the score in building-search.query.ts),
 * so a test seeds the rows in rank order. The fake applies the one rule the
 * real pipeline does in the facet: a campus filter narrows the rows and their
 * total, while the per-campus counts stay campus-agnostic. A search inside one
 * building (a `buildNo`) keeps only that building's rows, and the facility read
 * applies the real one's `buildNo` filter and parse: a row `facilityDoc`
 * rejects is left out. `searches` records each call's keyword, campus and
 * `buildNo`.
 */
import type { BuildingDoc, FacilityDoc, SpaceDoc } from "../../../../src/building/building.document";
import { facilityDoc } from "../../../../src/building/building.schema";
import type { BuildNo, Campus } from "../../../../src/building/building.types";
import type { BuildingSearchRepository } from "../../../../src/building/search/building-search.repository";
import type { RankedSearchResult } from "../../../../src/building/search/building-search.types";
import type { PublicOf } from "../public-of";

/** Rows in rank order. `total` and `truncated` stand for a match set larger than the rows returned. */
type Seeded<T> = { items: T[]; counts?: RankedSearchResult<T>["counts"]; total?: number; truncated?: boolean };

function ranked<T extends { campus: Campus }>(seeded: Seeded<T>, campus: Campus | undefined): RankedSearchResult<T> {
  const items = campus ? seeded.items.filter((item) => item.campus === campus) : seeded.items;
  const hssc = seeded.items.filter((item) => item.campus === "hssc").length;
  const nsc = seeded.items.length - hssc;
  return {
    items,
    counts: seeded.counts ?? { hssc, nsc, total: hssc + nsc },
    total: seeded.total ?? items.length,
    truncated: seeded.truncated ?? false,
  };
}

export class FakeBuildingSearchRepository implements PublicOf<BuildingSearchRepository> {
  buildings: Seeded<BuildingDoc> = { items: [] };
  spaces: Seeded<SpaceDoc> = { items: [] };
  facilities: FacilityDoc[] = [];
  searches: Array<{ collection: "buildings" | "spaces"; keyword: string; campus: Campus | undefined; buildNo?: BuildNo }> = [];

  async searchBuildings(keyword: string, campus?: Campus): Promise<RankedSearchResult<BuildingDoc>> {
    this.searches.push({ collection: "buildings", keyword, campus });
    return ranked(this.buildings, campus);
  }

  async searchSpaces(keyword: string, campus?: Campus, buildNo?: BuildNo): Promise<RankedSearchResult<SpaceDoc>> {
    this.searches.push({ collection: "spaces", keyword, campus, buildNo });
    const items = buildNo === undefined ? this.spaces.items : this.spaces.items.filter((space) => space.buildNo === buildNo);
    return ranked({ ...this.spaces, items }, campus);
  }

  async listFacilitiesByBuildNo(buildNo: BuildNo): Promise<FacilityDoc[]> {
    return this.facilities
      .filter((facility) => facility.buildNo === buildNo && facility.kind === "facility")
      .flatMap((facility) => {
        const parsed = facilityDoc.safeParse(facility);
        return parsed.success ? [parsed.data] : [];
      });
  }
}
