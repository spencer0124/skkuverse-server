import { z } from "zod";
import { instant } from "./instant.wire";

// `status` and `basis` are open enums: a client skips, or renders the providerText of, a value it does not know.
export const call = z.object({
  status: z.enum(["arriving", "enRoute", "waitingToDepart", "scheduled", "unknown"]),
  expectedArrivalAt: instant.nullable(),
  expectedDepartureAt: instant.nullable(),
  scheduledArrivalAt: instant.nullable(),
  scheduledDepartureAt: instant.nullable(),
  basis: z.enum(["provider", "estimate", "timetable"]),
  /** The stops with a stop before this one, plus one: 1 approaching, 0 standing here. */
  stopsAway: z.int().min(0).nullable(),
  /** Opaque, stable within one service day and one timetable revision; compared, never parsed. */
  runId: z.string().nullable(),
  vehicleId: z.string().nullable(),
  headsign: z.string().nullable(),
  isFirstRun: z.boolean().nullable(),
  /** On a board, the last run of its line and direction at this stop. */
  isLastRun: z.boolean().nullable(),
  isExpress: z.boolean().nullable(),
  providerText: z.string().nullable(),
});

export type Call = z.input<typeof call>;
