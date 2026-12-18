import { z } from "zod";
import { FACILITY_KINDS } from "../building.constants";
import { bilingualText, buildingCard } from "../building.wire";

const floorGroup = z.object({
  floor: bilingualText,
  /** WHY: the department names in this floor's room names, most rooms first, at most two; empty when none. SEE: docs/decisions/0025-building-detail-floor-labels-and-facilities.md */
  departments: z.array(z.string()),
  spaces: z.array(
    z.object({
      /** QUIRK(skku): a stored space can have no code (SpaceDoc); it is served as stored. */
      spaceCd: z.string().nullable(),
      name: bilingualText,
      conspaceCd: z.string().nullable().optional(),
    }),
  ),
});

/** WHY: read from the requested building, `fromFloor` (its own) to `toFloor` (the target's). */
const buildingConnection = z.object({
  targetSkkuId: z.int(),
  targetBuildNo: z.string().nullable(),
  targetDisplayNo: z.string().nullable(),
  targetName: bilingualText,
  fromFloor: bilingualText,
  toFloor: bilingualText,
});

const buildingCafeteria = z.object({
  /** CONTRACT(skkuverse-crawler): SKKU's conspaceCd, the cafeteria id skkuverse-crawler/py/src/skkuverse_crawler/modules/meals/models.py stores. */
  id: z.string(),
  name: bilingualText,
  /** WHY: the Korean floor name, the key `floors[].floor.ko` groups by; null when SKKU gives none. */
  floor: z.string().nullable(),
  spaceCd: z.string().nullable(),
});

const buildingFacility = z.object({
  /** CONTRACT(skkuverse-crawler): SKKU's conspaceCd, the `_id` of the `facilities` row skkuverse-crawler/py/src/skkuverse_crawler/modules/campusmap/sisul.py writes. */
  id: z.string(),
  /** WHY: a fixed key, so a change to a label never breaks a client that keys on it; `other` is a category the server has no key for. */
  kind: z.enum(FACILITY_KINDS),
  label: bilingualText,
  name: bilingualText,
  /** WHY: the Korean floor name; it matches a `floors[].floor.ko` only when `spaces` lists that floor, and is null when SKKU gives none. */
  floor: z.string().nullable(),
  spaceCd: z.string().nullable(),
});

export const buildingList = z.object({
  buildings: z.array(buildingCard),
});

export const buildingDetail = z.object({
  building: buildingCard,
  floors: z.array(floorGroup),
  connections: z.array(buildingConnection),
  cafeterias: z.array(buildingCafeteria),
  facilities: z.array(buildingFacility),
});

export type BuildingList = z.input<typeof buildingList>;
export type BuildingDetail = z.input<typeof buildingDetail>;
