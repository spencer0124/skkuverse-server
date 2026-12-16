/**
 * The root's shared decisions: the cluster key that makes the copies of one article one push and one list row, the
 * cross-references of the committed tab files.
 */

import { ObjectId } from "mongodb";
import {
  categoryReferenceProblems,
  clusterKeyOf,
  excludeReasonProblems,
} from "./notices.rules";
import type { CategoryConfig, SourceConfig } from "./notices.types";


describe("categoryReferenceProblems", () => {
  const sourceIds = new Set(["a", "b", "c"]);
  const label = { ko: "가", en: "A" };

  it("passes tabs whose sources, defaults and campus seeds all hold", () => {
    // Arrange
    const categories: CategoryConfig[] = [
      { id: "fixed", label, tabMode: "fixed", sourceId: "a" },
      { id: "picker", label, tabMode: "picker", sourceIds: ["a", "b"], maxSelection: 2, defaultIds: ["a"], campusDefaultIds: { hssc: ["b"] } },
    ];

    // Act & Assert
    expect(categoryReferenceProblems(categories, sourceIds)).toEqual([]);
  });

  it("names each broken reference with its category's index and id", () => {
    // Arrange
    const categories: CategoryConfig[] = [
      { id: "fixed", label, tabMode: "fixed", sourceId: "x" },
      { id: "picker", label, tabMode: "picker", sourceIds: ["a", "y"], maxSelection: 1, defaultIds: ["c"], campusDefaultIds: { nsc: ["a"] } },
    ];

    // Act
    const problems = categoryReferenceProblems(categories, sourceIds);

    // Assert
    expect(problems).toEqual([
      'categories[0] (fixed): sourceId "x" not found in sources.json',
      'categories[1] (picker): sourceId "y" in sourceIds not found in sources.json',
      'categories[1] (picker): defaultIds "c" is not in sourceIds',
      'categories[1] (picker): seed for campus "nsc" has 2 ids > maxSelection 1',
    ]);
  });
});

describe("excludeReasonProblems", () => {
  const source = (excludeReason: string | null): SourceConfig => ({
    id: "s",
    name: "S",
    campus: "hssc",
    college: null,
    crawlAvailable: excludeReason === null,
    excludeReason,
  });

  it("names a source whose reason has no copy, and passes one that has or needs none", () => {
    // Act
    const problems = excludeReasonProblems([source(null), source("known"), source("missing")], { known: { ko: "알려진" } });

    // Assert
    expect(problems).toEqual(['sources.json: "s" has excludeReason "missing" with no entry in exclude-reasons.json']);
  });
});

describe("clusterKeyOf", () => {
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));

  it.each([
    ["the crawler's dupOf", { _id: id(2), dupOf: id(1) }, id(1)],
    ["its own _id when the crawler has not linked it yet", { _id: id(2) }, id(2)],
    ["its own _id when dupOf is null", { _id: id(2), dupOf: null }, id(2)],
  ])("keys a notice on %s", (_case, notice, anchor) => {
    // Act & Assert
    expect(clusterKeyOf(notice)).toBe(anchor.toHexString());
  });
});
