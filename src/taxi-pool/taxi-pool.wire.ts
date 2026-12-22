import { z } from "zod";

/** The groups the app lists places under. Its free-text choice is the app's own and is never listed here. */
const placeGroup = z.enum(["hssc", "nsc", "station"]);

/** The label is Korean only: the route is publicly cached, so its body never varies by language. */
export const place = z.object({
  id: z.string(),
  label: z.string(),
  group: placeGroup,
});

/** Every place a post can start from or end at, in the order the app shows them. */
export const placeList = z.object({
  places: z.array(place),
});

export type Place = z.input<typeof place>;

export type PlaceList = z.input<typeof placeList>;
