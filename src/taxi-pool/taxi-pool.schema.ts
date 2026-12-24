import { z } from "zod";
import { MAX_TAXI_POOL_PLACE_LABEL_CODE_POINTS, TAXI_POOL_APP_PLACE_ID, TAXI_POOL_PLACE_ID_RE } from "./taxi-pool.constants";
import type { StoredPlaces } from "./taxi-pool.document";
import { toDuplicatePlaceIdIssues } from "./taxi-pool.rules";
import { place } from "./taxi-pool.wire";

const placeFile = place
  .extend({
    id: z
      .string()
      .regex(TAXI_POOL_PLACE_ID_RE)
      .refine((id) => id !== TAXI_POOL_APP_PLACE_ID, `must not be "${TAXI_POOL_APP_PLACE_ID}", which the app adds itself`)
      .describe("Never changes, and is never given to another place later: posts are stored under it"),
    label: z
      .string()
      .refine((label) => label === label.trim(), "must have no leading or trailing whitespace")
      .refine((label) => [...label].length >= 1 && [...label].length <= MAX_TAXI_POOL_PLACE_LABEL_CODE_POINTS, `must be 1 to ${MAX_TAXI_POOL_PLACE_LABEL_CODE_POINTS} code points`)
      .refine((label) => !/[\r\n\u2028\u2029]/.test(label), "must be one line")
      .describe("The place's name in Korean, the one language this list has"),
  })
  .strict();

export const placesDataset = z.strictObject({ places: z.array(placeFile) }).superRefine((file, ctx) => {
  for (const { path, message } of toDuplicatePlaceIdIssues(file)) ctx.addIssue({ code: "custom", path, message });
});

export type PlacesDataset = z.output<typeof placesDataset>;

export const storedPlaces = z.object({ revision: z.int().positive(), data: placesDataset }) satisfies z.ZodType<StoredPlaces>;
