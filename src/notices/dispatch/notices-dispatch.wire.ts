import { z } from "zod";

export const sweepSummary = z.object({
  status: z.enum(["ok", "in-progress"]),
  source: z.string(),
  /** Documents claimed, not groups: a merged group counts every member. */
  processed: z.number(),
  sent: z.number(),
  failed: z.number(),
  skippedNoTopics: z.number(),
  cfCalls: z.number().optional(),
  dedupedDocs: z.number().optional(),
  durationMs: z.number().optional(),
});

export type SweepSummary = z.input<typeof sweepSummary>;
