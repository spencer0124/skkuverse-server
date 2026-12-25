import { z } from "zod";
import type { StoredLaneCorridor } from "./bus-eta-lane.document";
import type { LaneCorridorData } from "./bus-eta-lane.types";

const latLng = z.strictObject({ lat: z.number().min(-90).max(90).describe("Latitude"), lng: z.number().min(-180).max(180).describe("Longitude") });

const sectionRange = z.strictObject({ from: z.number().int().nonnegative().describe("The first TOPIS section on the corridor in this direction; the script writes it"), to: z.number().int().nonnegative().describe("The last one; the script writes it") });

const corridorEnds = z.strictObject({ entry: latLng.describe("By hand: where the shuttle enters the bus lane, on the carriageway of this direction"), exit: latLng.describe("By hand: where it leaves the bus lane") });

export const laneCorridorDataset = z.strictObject({
  corridor: z.strictObject({
    centerline: z.array(latLng).min(2).describe("The middle of the expressway; the script writes it"),
    boundaries: z.array(z.strictObject({ name: z.string().min(1).describe("The junction's name"), alongM: z.number().nonnegative().describe("Meters along the centerline") })).min(2).describe("Its junctions; the script writes them"),
  }),
  entryExit: z.strictObject({ southbound: corridorEnds, northbound: corridorEnds }),
  probeRoutes: z
    .array(
      z.strictObject({
        routeId: z.string().regex(/^\d+$/).describe("The TOPIS id of an express bus on the same lane, whose speed times it; the script writes back its own list, so change PROBE_ROUTES there too"),
        name: z.string().min(1).describe("That bus's number"),
        sectOrds: z.strictObject({ southbound: sectionRange, northbound: sectionRange }),
      }),
    )
    .min(1),
}) satisfies z.ZodType<LaneCorridorData>;

export const storedLaneCorridor = z.object({ revision: z.int().positive(), data: laneCorridorDataset }) satisfies z.ZodType<StoredLaneCorridor>;
