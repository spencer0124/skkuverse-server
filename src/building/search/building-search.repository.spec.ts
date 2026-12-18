/**
 * The search aggregation BuildingSearchRepository sends, pinned as structure:
 * campus filters only inside the facet (the counts must span both campuses for
 * the app's campus toggle), the score is computed once before the facet, and
 * the strong and weak bands partition the match set under their own caps.
 * These say what the pipeline object looks like, not which documents match or
 * in what order; that query meaning is for a real-mongod spec
 * (ADR 0011, D6), so add no new structure pins here. Each search is
 * also pinned to the pipeline its query file builds, under the search bound.
 * The facility read of a search inside one building (ADR 0025, D3) is pinned by
 * its filter and projection and parsed where it is read: a row that fails
 * is left out and logged, at most hourly.
 */
const mockCollection = {
  aggregate: jest.fn(),
  find: jest.fn(),
};

jest.mock("../../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../../infra/db").HOT_READ_MAX_TIME_MS,
  getClient: jest.fn(() => ({
    db: () => ({ collection: () => mockCollection }),
  })),
}));

jest.mock("../../infra/logger", () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
}));

import type { Document } from "mongodb";
import { logText } from "../../../__tests__/helpers/log-text";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import logger from "../../infra/logger";
import type { BuildNo } from "../building.types";
import { BUILDING_SEARCH, SPACE_SEARCH, inBuildingSpaceSearch, rankedSearchPipeline } from "./building-search.query";
import { SPACE_SEARCH_LIMIT, SPACE_STRONG_MIN_SCORE, SPACE_WEAK_LIMIT } from "./building-search.rules";
import { BuildingSearchRepository } from "./building-search.repository";

describe("BuildingSearchRepository.searchSpaces pipeline assembly", () => {
  function capturePipeline(campus?: "hssc" | "nsc"): Promise<Document[]> {
    let captured: Document[] = [];
    mockCollection.aggregate.mockImplementation((pipeline: Document[]) => {
      captured = pipeline;
      return {
        toArray: jest
          .fn()
          .mockResolvedValue([
            { strong: [], weak: [], counts: [], total: [] },
          ]),
      };
    });
    return new BuildingSearchRepository().searchSpaces("27", campus).then(() => captured);
  }

  beforeEach(() => {
    mockCollection.aggregate.mockReset();
  });

  const facetOf = (pipeline: Document[]): Record<string, Document[]> =>
    (pipeline[2] as { $facet: Record<string, Document[]> }).$facet;

  it("keeps campus inside the facet, never in the leading $match", async () => {
    // Act
    const pipeline = await capturePipeline("nsc");
    const facet = facetOf(pipeline);

    // Assert
    expect(JSON.stringify(pipeline[0])).not.toContain("campus");
    expect(facet.strong?.[0]).toEqual({ $match: { campus: "nsc" } });
    expect(facet.weak?.[0]).toEqual({ $match: { campus: "nsc" } });
    expect(facet.total?.[0]).toEqual({ $match: { campus: "nsc" } });
    // counts must span both campuses.
    expect(JSON.stringify(facet.counts)).not.toContain("nsc");
  });

  it("omits the campus stage entirely when no campus is given", async () => {
    // Act
    const pipeline = await capturePipeline();
    const facet = facetOf(pipeline);

    // Assert
    expect(facet.strong?.[0]).toEqual({
      $match: { _score: { $gte: SPACE_STRONG_MIN_SCORE } },
    });
    expect(facet.total?.[0]).toEqual({ $count: "n" });
  });

  it("scores once before the facet, not per band", async () => {
    // Act
    const pipeline = await capturePipeline();
    const facet = facetOf(pipeline);

    // Assert
    expect(pipeline[1]).toHaveProperty("$addFields._score");
    for (const band of [facet.strong, facet.weak]) {
      expect(JSON.stringify(band)).not.toContain("$addFields");
    }
  });

  it("splits the caps by band so a weak query cannot flood the client", async () => {
    // Act
    const pipeline = await capturePipeline();
    const facet = facetOf(pipeline);

    // Assert
    expect(facet.strong).toContainEqual({ $limit: SPACE_SEARCH_LIMIT });
    expect(facet.weak).toContainEqual({ $limit: SPACE_WEAK_LIMIT });
    // Bands must partition the match set — no row counted twice, none dropped.
    expect(facet.strong).toContainEqual({
      $match: { _score: { $gte: SPACE_STRONG_MIN_SCORE } },
    });
    expect(facet.weak).toContainEqual({
      $match: { _score: { $lt: SPACE_STRONG_MIN_SCORE } },
    });
    for (const band of [facet.strong, facet.weak]) {
      expect(band).toContainEqual({ $sort: { _score: -1, spaceCd: 1, buildNo: 1, campus: 1 } });
      expect(band).toContainEqual({
        $project: { _id: 0, _score: 0, sources: 0, syncedAt: 0 },
      });
    }
  });
});

describe("BuildingSearchRepository reads", () => {
  beforeEach(() => {
    mockCollection.aggregate.mockReset();
    mockCollection.aggregate.mockReturnValue({
      toArray: jest.fn().mockResolvedValue([{ strong: [], weak: [], counts: [], total: [] }]),
    });
  });

  it("searchBuildings sends the buildings pipeline its query file builds, bounded at 5 s", async () => {
    // Act
    await new BuildingSearchRepository().searchBuildings("법학", "hssc");

    // Assert
    expect(mockCollection.aggregate.mock.calls).toEqual([[rankedSearchPipeline(BUILDING_SEARCH, "법학", "hssc"), { maxTimeMS: 5000 }]]);
  });

  it("searchSpaces sends the spaces pipeline its query file builds, bounded at 5 s", async () => {
    // Act
    await new BuildingSearchRepository().searchSpaces("27");

    // Assert
    expect(mockCollection.aggregate.mock.calls).toEqual([[rankedSearchPipeline(SPACE_SEARCH, "27", undefined), { maxTimeMS: 5000 }]]);
  });
});

describe("BuildingSearchRepository.searchSpaces with a buildNo", () => {
  it("sends the pipeline its query file builds for that building, bounded at 5 s", async () => {
    // Arrange
    mockCollection.aggregate.mockReset();
    mockCollection.aggregate.mockReturnValue({
      toArray: jest.fn().mockResolvedValue([{ strong: [], weak: [], counts: [], total: [] }]),
    });

    // Act
    await new BuildingSearchRepository().searchSpaces("수선", "nsc", "162" as BuildNo);

    // Assert
    expect(mockCollection.aggregate.mock.calls).toEqual([
      [rankedSearchPipeline(inBuildingSpaceSearch("162" as BuildNo), "수선", "nsc"), { maxTimeMS: 5000 }],
    ]);
  });
});

describe("BuildingSearchRepository.listFacilitiesByBuildNo", () => {
  const PRINTER = {
    _id: "20202011",
    kind: "facility",
    buildNo: "162",
    name: { ko: "프린트매니저", en: "Print Manager" },
    category: { ko: "프린트매니저", en: "Print manager" },
    floor: { ko: "1층", en: "1F" },
    spaceCd: null,
    keywords: ["출력"],
  };

  function readsRows(rows: unknown[]): void {
    mockCollection.find.mockReset();
    mockCollection.find.mockReturnValue({ toArray: jest.fn().mockResolvedValue(rows) });
  }

  beforeEach(() => {
    jest.mocked(logger.warn).mockClear();
  });

  it("reads the building's facility rows by buildNo, with only the fields the hits show, under the hot-read bound", async () => {
    // Arrange
    readsRows([]);

    // Act
    await new BuildingSearchRepository().listFacilitiesByBuildNo("162" as BuildNo);

    // Assert
    expect(mockCollection.find.mock.calls).toEqual([
      [
        { buildNo: "162", kind: "facility" },
        { projection: { _id: 1, kind: 1, buildNo: 1, name: 1, category: 1, floor: 1, spaceCd: 1, keywords: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS },
      ],
    ]);
  });

  it("returns the rows that parse, a row with no floor included, and drops the writer's other fields", async () => {
    // Arrange
    const noFloor = Object.fromEntries(Object.entries({ ...PRINTER, _id: "20202012" }).filter(([field]) => field !== "floor"));
    readsRows([{ ...PRINTER, bizKind: "0513", hours: null }, noFloor]);

    // Act
    const facilities = await new BuildingSearchRepository().listFacilitiesByBuildNo("162" as BuildNo);

    // Assert
    expect(facilities).toEqual([PRINTER, { ...noFloor, floor: null }]);
  });

  it("leaves out a row that does not parse and logs its id once an hour", async () => {
    // Arrange
    const broken = { ...PRINTER, _id: "20202013", keywords: "출력" };
    readsRows([PRINTER, broken]);
    const repository = new BuildingSearchRepository();

    // Act
    const facilities = await repository.listFacilitiesByBuildNo("162" as BuildNo);
    await repository.listFacilitiesByBuildNo("162" as BuildNo);

    // Assert
    expect(facilities).toEqual([PRINTER]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logText(jest.mocked(logger.warn).mock.calls[0])).toContain("20202013: keywords");
  });
});
