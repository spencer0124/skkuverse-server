import { z } from "zod";
import { isSkkuId } from "../building.rules";
import { campusFilter } from "../building.schema";

const MISSING_QUERY_MESSAGE = "q parameter is required";
const INVALID_ID_MESSAGE = "skkuId must be a positive integer";

export const buildingSearchQuery = z.object({
  q: z.string({ error: MISSING_QUERY_MESSAGE }).trim().min(1, { error: MISSING_QUERY_MESSAGE }),
  campus: campusFilter,
  skkuId: z
    .string({ error: INVALID_ID_MESSAGE })
    .transform((s) => parseInt(s, 10))
    .refine(isSkkuId, { error: INVALID_ID_MESSAGE })
    .optional(),
});
export type BuildingSearchQuery = z.output<typeof buildingSearchQuery>;
