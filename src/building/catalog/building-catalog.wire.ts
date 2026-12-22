import { z } from "zod";
import { FACILITY_KINDS } from "../building.constants";
import { bilingualText, buildingCard } from "../building.wire";

const floorGroup = z.object({
  floor: bilingualText,
  /** the department names in this floor's room names, most rooms first, at most two; empty when none. */
  departments: z.array(z.string()),
  spaces: z.array(
    z.object({
      spaceCd: z.string().nullable(),
      name: bilingualText,
      conspaceCd: z.string().nullable().optional(),
    }),
  ),
});

const buildingConnection = z.object({
  targetSkkuId: z.int(),
  targetBuildNo: z.string().nullable(),
  targetDisplayNo: z.string().nullable(),
  targetName: bilingualText,
  fromFloor: bilingualText,
  toFloor: bilingualText,
});

const buildingCafeteria = z.object({
  id: z.string(),
  name: bilingualText,
  /** the Korean floor name, the key `floors[].floor.ko` groups by; null when SKKU gives none. */
  floor: z.string().nullable(),
  spaceCd: z.string().nullable(),
});

const buildingFacility = z.object({
  id: z.string(),
  /** a fixed key, so a change to a label never breaks a client that keys on it; `other` is a category the server has no key for. */
  kind: z.enum(FACILITY_KINDS),
  label: bilingualText,
  name: bilingualText,
  /** the Korean floor name; it matches a `floors[].floor.ko` only when `spaces` lists that floor, and is null when SKKU gives none. */
  floor: z.string().nullable(),
  spaceCd: z.string().nullable(),
  /** true when `name.ko` says more than the kind's Korean label does, so a client shows the name beside the kind; decided on the Korean names. */
  hasDistinctName: z.boolean().optional(),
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
