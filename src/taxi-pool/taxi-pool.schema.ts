import { z } from "zod";
import { REGISTRY_ID_RE } from "../shared/registry-id.constants";
import type { StoredPlaces } from "./taxi-pool.document";
import { toDuplicatePlaceIdIssues } from "./taxi-pool.rules";
import { place } from "./taxi-pool.wire";

const placeFile = place
  .extend({
    id: z.string().regex(REGISTRY_ID_RE),
    label: z.string().refine((label) => label.trim() !== "", "must be non-blank text"),
  })
  .strict();

export const placesDataset = z.strictObject({ places: z.array(placeFile) }).superRefine((file, ctx) => {
  for (const { path, message } of toDuplicatePlaceIdIssues(file)) ctx.addIssue({ code: "custom", path, message });
});

export type PlacesDataset = z.output<typeof placesDataset>;

export const storedPlaces = z.object({ revision: z.int().positive(), data: placesDataset }) satisfies z.ZodType<StoredPlaces>;
