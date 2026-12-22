import { z } from "zod";
import { REGISTRY_ID_RE } from "../shared/registry-id.constants";
import type { StoredDepartureSpots } from "./taxi-pool.document";
import { toDuplicateDepartureSpotIdIssues } from "./taxi-pool.rules";
import { departureSpot } from "./taxi-pool.wire";

const departureSpotFile = departureSpot
  .extend({
    id: z.string().regex(REGISTRY_ID_RE),
    label: z.string().refine((label) => label.trim() !== "", "must be non-blank text"),
  })
  .strict();

export const departureSpotsDataset = z.strictObject({ departureSpots: z.array(departureSpotFile) }).superRefine((file, ctx) => {
  for (const { path, message } of toDuplicateDepartureSpotIdIssues(file)) ctx.addIssue({ code: "custom", path, message });
});

export type DepartureSpotsDataset = z.output<typeof departureSpotsDataset>;

export const storedDepartureSpots = z.object({ revision: z.int().positive(), data: departureSpotsDataset }) satisfies z.ZodType<StoredDepartureSpots>;
