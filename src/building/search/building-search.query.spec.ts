import type { Document } from "mongodb";
import type { BuildNo } from "../building.types";
import { BUILDING_TIERS, SPACE_SEARCH_LIMIT, SPACE_TIERS, SPACE_WEAK_LIMIT, tierRegex } from "./building-search.rules";
import {
  BUILDING_SEARCH,
  SPACE_SEARCH,
  inBuildingSpaceSearch,
  rankedSearchPipeline,
  spaceKeywordFilter,
  tiersToScoreExpr,
  toRankedResult,
} from "./building-search.query";

describe("ADR 0011 D6: tiersToScoreExpr — the Mongo compiler", () => {
  const expr = tiersToScoreExpr(SPACE_TIERS, "27") as {
    $switch: { branches: Array<{ then: number }>; default: number };
  };

  it("emits one branch per tier, descending, with default 0", () => {
    expect(expr.$switch.branches).toHaveLength(SPACE_TIERS.length);
    const scores = expr.$switch.branches.map((br) => br.then);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(expr.$switch.default).toBe(0);
  });

  it("ADR 0006 D8: matches each scored path as stored, with no type guard, case-insensitively", () => {
    const json = JSON.stringify(expr);
    const regexMatches = json.match(/"\$regexMatch"/g) ?? [];
    const inputs = [...json.matchAll(/"input":"(\$[\w.]+)"/g)].map((m) => m[1]);
    const options = json.match(/"options":"i"/g) ?? [];

    expect(inputs).toHaveLength(regexMatches.length);
    expect(new Set(inputs)).toEqual(new Set(["$spaceCd", "$buildingName.ko", "$buildingName.en", "$name.ko", "$name.en"]));
    expect(json).not.toContain("$type");
    expect(json).not.toContain("$cond");
    expect(json).not.toContain("$ifNull");
    expect(options).toHaveLength(regexMatches.length);
  });

  it("ADR 0006 D8: matches each building path as stored too", () => {
    const json = JSON.stringify(tiersToScoreExpr(BUILDING_TIERS, "27"));
    const inputs = [...json.matchAll(/"input":"(\$[\w.]+)"/g)].map((m) => m[1]);

    expect(new Set(inputs)).toEqual(new Set(["$displayNo", "$name.ko", "$name.en", "$description.ko"]));
    expect(json).not.toContain("$type");
  });

  it("derives its patterns from the shared tierRegex", () => {
    expect(tierRegex("exact", "27")).toBe("^27$");
    expect(tierRegex("prefix", "27")).toBe("^27");
    expect(tierRegex("substring", "27")).toBe("27");
    expect(JSON.stringify(expr)).toContain('"regex":"^27"');
  });
});

describe("ADR 0011 D6: spaceKeywordFilter stays campus-free", () => {
  it.each(["27", "204", "도서관"])("has no campus key for q=%s", (q) => {
    expect("campus" in spaceKeywordFilter(q)).toBe(false);
  });
});

describe("ADR 0011 D6: inBuildingSpaceSearch", () => {
  const BUILDING_162 = "162" as BuildNo;
  const pattern = { $regex: "수선", $options: "i" };

  it("holds the match to the building's buildNo and reads no path that carries the building's name", () => {
    const filter = inBuildingSpaceSearch(BUILDING_162).keywordFilter("수선");

    expect(filter).toEqual({ buildNo: "162", $or: [{ spaceCd: pattern }, { "name.ko": pattern }, { "name.en": pattern }] });
  });

  it("keeps the global filter's paths, the building's name included", () => {
    const { $or } = spaceKeywordFilter("수선") as { $or: Array<Record<string, unknown>> };

    expect($or.flatMap((branch) => Object.keys(branch)).sort()).toEqual(["buildingName.en", "buildingName.ko", "name.en", "name.ko", "spaceCd"]);
  });

  it("ranks under the global search's caps and sort, in both bands", () => {
    const pipeline = rankedSearchPipeline(inBuildingSpaceSearch(BUILDING_162), "수선", "nsc");
    const global = rankedSearchPipeline(SPACE_SEARCH, "수선", "nsc");
    const facet = (stages: Document[]) => stages.find((stage) => "$facet" in stage)?.["$facet"] as Record<string, Document[]>;

    expect(facet(pipeline).strong).toContainEqual({ $limit: SPACE_SEARCH_LIMIT });
    expect(facet(pipeline).weak).toContainEqual({ $limit: SPACE_WEAK_LIMIT });
    expect(rowSorts(pipeline)).toEqual(rowSorts(global));
  });
});

function rowSorts(pipeline: Document[]): Array<Array<[string, unknown]>> {
  const facet = pipeline.find((stage) => "$facet" in stage)?.["$facet"] as Record<string, Document[]>;
  return ["strong", "weak"].map((name) => {
    const sort = facet[name]?.find((stage) => "$sort" in stage)?.["$sort"] as Document;
    return Object.entries(sort);
  });
}

describe("ADR 0011 D6: rankedSearchPipeline — the sort is a total order", () => {
  it("sorts spaces by score, then by their unique key spaceCd, buildNo, campus", () => {
    const sorts = rowSorts(rankedSearchPipeline(SPACE_SEARCH, "312"));

    const unique = [["_score", -1], ["spaceCd", 1], ["buildNo", 1], ["campus", 1]];
    expect(sorts).toEqual([unique, unique]);
  });

  it("sorts buildings by score, then by _id", () => {
    const sorts = rowSorts(rankedSearchPipeline(BUILDING_SEARCH, "312"));

    const unique = [["_score", -1], ["_id", 1]];
    expect(sorts).toEqual([unique, unique]);
  });
});

describe("toRankedResult", () => {
  it("maps per-campus groups into the counts envelope", () => {
    const r = toRankedResult([
      {
        strong: [1, 2],
        weak: [],
        counts: [{ _id: "nsc" as const, n: 269 }],
        total: [{ n: 269 }],
      },
    ]);

    expect(r.counts).toEqual({ hssc: 0, nsc: 269, total: 269 });
    expect(r.truncated).toBe(true);
  });

  it("concatenates strong before weak so relevance order survives", () => {
    const r = toRankedResult([
      {
        strong: ["27101", "27102"],
        weak: ["91227"],
        counts: [{ _id: "nsc" as const, n: 3 }],
        total: [{ n: 3 }],
      },
    ]);

    expect(r.items).toEqual(["27101", "27102", "91227"]);
    expect(r.truncated).toBe(false);
  });

  it("ignores a null campus group rather than folding it into a campus", () => {
    const r = toRankedResult([
      {
        strong: [],
        weak: [],
        counts: [
          { _id: null, n: 4 },
          { _id: "hssc" as const, n: 6 },
        ],
        total: [{ n: 10 }],
      },
    ]);

    expect(r.counts).toEqual({ hssc: 6, nsc: 0, total: 6 });
  });

  it("treats an empty $count as zero (not a silent fallback)", () => {
    const r = toRankedResult([
      { strong: [], weak: [], counts: [], total: [] },
    ]);

    expect(r.total).toBe(0);
    expect(r.truncated).toBe(false);
  });

  it("throws when $facet yields no document — a pipeline-shape bug", () => {
    expect(() => toRankedResult([])).toThrow(
      "[building] search $facet returned no document",
    );
  });
});
