import { escapeRegex } from "../../shared/regex.util";
import type { StringPath } from "../../shared/string-path.types";
import type { BuildingDoc, FacilityDoc, SpaceDoc } from "../building.document";
import type { BilingualText } from "../building.types";
import type { RelevanceTier, TierMode } from "./building-search.types";

const SPACE_SEARCH_LIMIT = 1000;
const SPACE_WEAK_LIMIT = 100;

const BUILDING_SEARCH_LIMIT = 100;
const BUILDING_WEAK_LIMIT = 10;

const NO_TIER_SCORE = 0;

const SPACE_TIERS: readonly RelevanceTier<SpaceDoc>[] = [
  { score: 60, paths: ["spaceCd"], mode: "exact" },
  { score: 50, paths: ["spaceCd"], mode: "prefix" },
  { score: 40, paths: ["buildingName.ko", "buildingName.en"], mode: "prefix" },
  { score: 30, paths: ["name.ko", "name.en"], mode: "prefix" },
  { score: 20, paths: ["spaceCd"], mode: "substring" },
  { score: 10, paths: ["buildingName.ko", "buildingName.en"], mode: "substring" },
  { score: 5, paths: ["name.ko", "name.en"], mode: "substring" },
];

// skkuverse-crawler stores `displayNo`, which this match needs; the other reads derive it from `buildNo`.
const BUILDING_TIERS: readonly RelevanceTier<BuildingDoc>[] = [
  { score: 50, paths: ["displayNo"], mode: "exact" },
  { score: 40, paths: ["displayNo"], mode: "prefix" },
  { score: 30, paths: ["name.ko", "name.en"], mode: "prefix" },
  { score: 20, paths: ["name.ko", "name.en"], mode: "substring" },
  { score: 10, paths: ["description.ko"], mode: "substring" },
];

function scoreOfTier<TDoc>(tiers: readonly RelevanceTier<TDoc>[], mode: TierMode, path: StringPath<TDoc>): number {
  const tier = tiers.find((t) => t.mode === mode && t.paths.includes(path));
  if (!tier) throw new Error(`[building] no ${mode} relevance tier on ${path}`);
  return tier.score;
}

const SPACE_STRONG_MIN_SCORE = scoreOfTier(SPACE_TIERS, "prefix", "spaceCd");

const BUILDING_STRONG_MIN_SCORE = scoreOfTier(BUILDING_TIERS, "substring", "name.ko");

// Mongo matches with PCRE2 and scoreLocally with the JS engine. They agree on an
// escaped literal with optional anchors, so keep every pattern to that.
function tierRegex(mode: TierMode, escaped: string): string {
  switch (mode) {
    case "exact":
      return `^${escaped}$`;
    case "prefix":
      return `^${escaped}`;
    case "substring":
      return escaped;
  }
}

function readPath(doc: Record<string, unknown>, path: string): string {
  let current: unknown = doc;
  for (const key of path.split(".")) {
    if (typeof current !== "object" || current === null) return "";
    current = (current as Record<string, unknown>)[key];
  }
  return typeof current === "string" ? current : "";
}

function scoreLocally<TDoc>(tiers: readonly RelevanceTier<TDoc>[], keyword: string, doc: Record<string, unknown>): number {
  const escaped = escapeRegex(keyword);
  for (const tier of tiers) {
    const tierPattern = new RegExp(tierRegex(tier.mode, escaped), "i");
    if (tier.paths.some((path) => tierPattern.test(readPath(doc, path)))) return tier.score;
  }
  return NO_TIER_SCORE;
}

function isFacilityHit(keyword: string, { name, keywords }: FacilityDoc, label: BilingualText): boolean {
  const needle = keyword.toLowerCase();
  return [name.ko, name.en, label.ko, label.en, ...keywords].some((text) => text.toLowerCase().includes(needle));
}

export {
  BUILDING_SEARCH_LIMIT,
  BUILDING_STRONG_MIN_SCORE,
  BUILDING_TIERS,
  BUILDING_WEAK_LIMIT,
  NO_TIER_SCORE,
  SPACE_SEARCH_LIMIT,
  SPACE_STRONG_MIN_SCORE,
  SPACE_TIERS,
  SPACE_WEAK_LIMIT,
  isFacilityHit,
  scoreLocally,
  tierRegex,
};
