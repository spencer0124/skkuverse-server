import { z } from "zod";

export const busGroupVisibility = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("always") }),
  z
    .strictObject({
      type: z.literal("dateRange"),
      from: z.iso.date(),
      fromTime: z.iso.time({ precision: -1 }).optional(),
      until: z.iso.date(),
    })
    .refine((range) => range.from <= range.until, { path: ["until"], message: "must not be before from" }),
]);
