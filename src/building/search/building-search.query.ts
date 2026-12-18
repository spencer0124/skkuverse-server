import type { Document, Filter } from "mongodb";
import { escapeRegex } from "../../shared/regex.util";
import type { BuildingDoc, SpaceDoc } from "../building.document";
import { CAMPUSES } from "../building.constants";
import { isCampus } from "../building.rules";
import type { BuildNo, Campus } from "../building.types";
import {
  BUILDING_SEARCH_LIMIT,
  BUILDING_STRONG_MIN_SCORE,
  BUILDING_TIERS,
  BUILDING_WEAK_LIMIT,
  NO_TIER_SCORE,
  SPACE_SEARCH_LIMIT,
  SPACE_STRONG_MIN_SCORE,
  SPACE_TIERS,
  SPACE_WEAK_LIMIT,
  tierRegex,
} from "./building-search.rules";
import type { RankedFacet, RankedSearchResult, RelevanceTier } from "./building-search.types";

// QUIRK(mongo): $regexMatch throws on a non-string, and a stored space can have spaceCd: null (SpaceDoc).
// `$type`, not `$ifNull`, so a numeric spaceCd from SKKU cannot fail every
// search either (ADR 0006, Consequences).
function pathMatches(path: string, regex: string): Document {
  const field = `$${path}`;
  return {
    $regexMatch: {
      input: { $cond: [{ $eq: [{ $type: field }, "string"] }, field, ""] },
      regex,
      options: "i",
    },
  };
}

/** EVIDENCE: case-insensitive rather than uppercased: one production spaceCd is lowercase (712115b). */
function tiersToScoreExpr<TDoc>(
  tiers: readonly RelevanceTier<TDoc>[],
  keyword: string,
): Document {
  const escaped = escapeRegex(keyword);
  const branches = tiers.map((tier) => {
    const regex = tierRegex(tier.mode, escaped);
    const cases = tier.paths.map((path) => pathMatches(path, regex));
    const first = cases[0];
    if (!first) {
      throw new Error("[building] relevance tier declares no paths");
    }
    return {
      case: cases.length === 1 ? first : { $or: cases },
      then: tier.score,
    };
  });
  return { $switch: { branches, default: NO_TIER_SCORE } };
}

/** WHY: campus-free: the counts share it, and the app's campus toggle shows both campuses. Reads the paths its tiers read. */
function spaceKeywordFilter(keyword: string, tiers: readonly RelevanceTier<SpaceDoc>[] = SPACE_TIERS): Filter<SpaceDoc> {
  const keywordPattern = { $regex: escapeRegex(keyword), $options: "i" };
  const paths = new Set(tiers.flatMap((tier) => tier.paths));
  return { $or: [...paths].map((path) => ({ [path]: keywordPattern })) };
}

/** SEE: docs/decisions/0006-building-search-relevance-ranking.md ("Buildings match `displayNo`, never `buildNo`"). */
function buildingKeywordFilter(keyword: string): Filter<BuildingDoc> {
  const escaped = escapeRegex(keyword);
  const keywordPattern = { $regex: escaped, $options: "i" };
  return {
    $or: [
      { "name.ko": keywordPattern },
      { "name.en": keywordPattern },
      { "description.ko": keywordPattern },
      { displayNo: { $regex: `^${escaped}`, $options: "i" } },
    ],
  };
}

function toRankedResult<T>(facets: readonly RankedFacet<T>[]): RankedSearchResult<T> {
  const facet = facets[0];
  if (!facet) {
    throw new Error("[building] search $facet returned no document");
  }
  const campusCounts: Record<Campus, number> = { hssc: 0, nsc: 0 };
  // QUIRK(mongo): $group gives a document without `campus` the _id null: it counts for neither campus.
  for (const row of facet.counts) {
    if (isCampus(row._id)) campusCounts[row._id] = row.n;
  }
  const campusTotal = CAMPUSES.reduce((sum, campus) => sum + campusCounts[campus], 0);
  const ranked = [...facet.strong, ...facet.weak];
  // QUIRK(mongo): not a silent fallback: $count emits no document when the match set is empty.
  const total = facet.total[0]?.n ?? 0;
  return {
    items: ranked,
    counts: { ...campusCounts, total: campusTotal },
    total,
    truncated: total > ranked.length,
  };
}

interface RankedSearchSpec<TDoc> {
  keywordFilter: (keyword: string) => Document;
  tiers: readonly RelevanceTier<TDoc>[];
  strongMinScore: number;
  strongLimit: number;
  weakLimit: number;
  projection: Readonly<Record<string, 0>>;
  /** WHY: must make the sort a total order, so the response is stable across syncs. */
  tiebreak: Readonly<Record<string, 1>>;
}

/** WHY: the unique key breaks ties: the writer's upserts and deletes reorder documents, and a spaceCd repeats across campuses. */
const SPACE_SEARCH: RankedSearchSpec<SpaceDoc> = {
  keywordFilter: spaceKeywordFilter,
  tiers: SPACE_TIERS,
  strongMinScore: SPACE_STRONG_MIN_SCORE,
  strongLimit: SPACE_SEARCH_LIMIT,
  weakLimit: SPACE_WEAK_LIMIT,
  projection: { _id: 0, _score: 0, sources: 0, syncedAt: 0 },
  tiebreak: { spaceCd: 1, buildNo: 1, campus: 1 },
};

/** WHY: every space of a building matches its name, so inside one the name's tiers and paths would only fill the weak cap (ADR 0025, D3). */
function inBuildingSpaceSearch(buildNo: BuildNo): RankedSearchSpec<SpaceDoc> {
  const tiers = SPACE_TIERS.filter((tier) => !tier.paths.some((path) => path.startsWith("buildingName.")));
  return { ...SPACE_SEARCH, tiers, keywordFilter: (keyword) => ({ buildNo, ...spaceKeywordFilter(keyword, tiers) }) };
}

/** WHY: _id, SKKU's integer id, breaks ties; `sync`, `enrichVersion` and `extensions` are the writer's bookkeeping. */
const BUILDING_SEARCH: RankedSearchSpec<BuildingDoc> = {
  keywordFilter: buildingKeywordFilter,
  tiers: BUILDING_TIERS,
  strongMinScore: BUILDING_STRONG_MIN_SCORE,
  strongLimit: BUILDING_SEARCH_LIMIT,
  weakLimit: BUILDING_WEAK_LIMIT,
  projection: { _score: 0, sync: 0, enrichVersion: 0, extensions: 0 },
  tiebreak: { _id: 1 },
};

/** WHY: one $facet returns the rows and the counts, so the counts cannot describe another predicate. */
function rankedSearchPipeline<TDoc>(search: RankedSearchSpec<TDoc>, keyword: string, campus?: Campus): Document[] {
  const campusStage: Document[] = campus ? [{ $match: { campus } }] : [];
  const projectStage = { $project: { ...search.projection } };
  const sortStage = { $sort: { _score: -1, ...search.tiebreak } };

  return [
    { $match: search.keywordFilter(keyword) },
    { $addFields: { _score: tiersToScoreExpr(search.tiers, keyword) } },
    {
      $facet: {
        strong: [
          ...campusStage,
          { $match: { _score: { $gte: search.strongMinScore } } },
          sortStage,
          { $limit: search.strongLimit },
          projectStage,
        ],
        weak: [
          ...campusStage,
          { $match: { _score: { $lt: search.strongMinScore } } },
          sortStage,
          { $limit: search.weakLimit },
          projectStage,
        ],
        counts: [{ $group: { _id: "$campus", n: { $sum: 1 } } }],
        total: [...campusStage, { $count: "n" }],
      },
    },
  ];
}

export {
  BUILDING_SEARCH,
  SPACE_SEARCH,
  buildingKeywordFilter,
  inBuildingSpaceSearch,
  rankedSearchPipeline,
  spaceKeywordFilter,
  tiersToScoreExpr,
  toRankedResult,
};
