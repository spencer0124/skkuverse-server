import { z } from "zod";
import { CAFETERIA_CAMPUSES } from "../meals.constants";

const bilingualText = z.object({ ko: z.string(), en: z.string() });

const cafeteriaBuilding = z.object({
  skkuId: z.int(),
  buildNo: z.string(),
  displayNo: z.string().nullable(),
  name: bilingualText,
});

const cafeteria = z.object({
  id: z.string(),
  campus: z.enum(CAFETERIA_CAMPUSES),
  name: bilingualText,
  /** null when no stored building has the cafeteria's buildNo. */
  building: cafeteriaBuilding.nullable(),
  floor: bilingualText.nullable(),
  spaceCd: z.string().nullable(),
  location: z.object({ type: z.literal("Point"), coordinates: z.tuple([z.number(), z.number()]) }).nullable(),
});

export const cafeteriaList = z.object({
  cafeterias: z.array(cafeteria),
});

export type CafeteriaList = z.input<typeof cafeteriaList>;
