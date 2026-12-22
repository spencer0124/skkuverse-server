import { z } from "zod";
import { campus } from "../shared/campus.wire";

/** The label is Korean only: the route is publicly cached, so its body never varies by language. */
export const departureSpot = z.object({
  id: z.string(),
  campus,
  label: z.string(),
});

/** Every spot of both campuses, in the order the app shows them; the app keeps the departure campus's spots. */
export const departureSpotList = z.object({
  departureSpots: z.array(departureSpot),
});

export type DepartureSpot = z.input<typeof departureSpot>;

export type DepartureSpotList = z.input<typeof departureSpotList>;
