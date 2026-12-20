import { z } from "zod";
import { miniAppIndexEntry } from "../miniapps.wire";

/** The registry schema's version, bumped only on a breaking change. */
export const miniAppIndex = z.object({
  version: z.number(),
  miniApps: z.array(miniAppIndexEntry),
});

export type MiniAppIndex = z.input<typeof miniAppIndex>;
