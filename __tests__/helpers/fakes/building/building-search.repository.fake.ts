import type { BuildingDoc, FacilityDoc, SpaceDoc } from "../../../../src/building/building.document";
import { facilityDoc } from "../../../../src/building/building.schema";
import type { BuildNo, Campus } from "../../../../src/building/building.types";
import type { BuildingSearchRepository } from "../../../../src/building/search/building-search.repository";
import type { RankedSearchResult } from "../../../../src/building/search/building-search.types";
import type { PublicOf } from "../public-of";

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
