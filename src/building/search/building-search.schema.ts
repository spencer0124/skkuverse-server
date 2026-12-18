import { z } from "zod";
import { isSkkuId } from "../building.rules";
import { campusFilter } from "../building.schema";

const MISSING_QUERY_MESSAGE = "q parameter is required";
const INVALID_ID_MESSAGE = "skkuId must be a positive integer";

/** WHY: `q` is declared first, so a request failing both checks reports MISSING_QUERY. */
export const buildingSearchQuery = z.object({
  q: z.string({ error: MISSING_QUERY_MESSAGE }).trim().min(1, { error: MISSING_QUERY_MESSAGE }),
  campus: campusFilter,
  /** WHY: read as the detail route's `:skkuId` is: parseInt, so "12abc" is 12, and an id parseInt cannot hold exactly is a 400. */
  skkuId: z
    .string({ error: INVALID_ID_MESSAGE })
    .transform((s) => parseInt(s, 10))
    .refine(isSkkuId, { error: INVALID_ID_MESSAGE })
    .optional(),
});
export type BuildingSearchQuery = z.output<typeof buildingSearchQuery>;
