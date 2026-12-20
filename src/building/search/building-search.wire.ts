import { z } from "zod";
import { FACILITY_KINDS } from "../building.constants";
import { bilingualText, buildingCard } from "../building.wire";

const spaceGroup = z.object({
  /** null when no building carries the space's `buildNo`. */
  skkuId: z.int().nullable(),
  buildNo: z.string(),
  displayNo: z.string().nullable(),
  campus: buildingCard.shape.campus,
  campusLabel: z.string(),
  buildingName: bilingualText.optional(),
  items: z.array(
    z.object({
      spaceCd: z.string().nullable(),
      name: bilingualText,
      floor: bilingualText,
    }),
  ),
});

const facilityHit = z.object({
  id: z.string(),
  kind: z.enum(FACILITY_KINDS),
  label: bilingualText,
  name: bilingualText,
  floor: bilingualText,
  spaceCd: z.string().nullable(),
});

/** per campus whatever `campus` asked for. */
const searchCounts = z.object({
  hssc: z.int(),
  nsc: z.int(),
  total: z.int(),
});

const searchLimit = z.object({
  limit: z.int(),
  total: z.int(),
  truncated: z.boolean(),
});

export const buildingSearchData = z.object({
  buildings: z.array(buildingCard),
  spaces: z.array(spaceGroup),
  /** filled only for a search inside one building (`skkuId`); empty otherwise. */
  facilities: z.array(facilityHit),
});

export const buildingSearchMeta = z.object({
  keyword: z.string(),
  buildingCount: z.int(),
  spaceCount: z.int(),
  facilityCount: z.int(),
  counts: z.object({ building: searchCounts, space: searchCounts }),
  limits: z.object({ building: searchLimit, space: searchLimit }),
});

export type FacilityHit = z.input<typeof facilityHit>;
export type BuildingSearchData = z.input<typeof buildingSearchData>;
export type BuildingSearchMeta = z.input<typeof buildingSearchMeta>;
