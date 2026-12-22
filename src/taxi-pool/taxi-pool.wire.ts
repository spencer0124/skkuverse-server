import { z } from "zod";

/** The label is Korean only: the route is publicly cached, so its body never varies by language. */
export const place = z.object({
  id: z.string(),
  label: z.string(),
});

/** Every place a post can start from or end at, in the order the app shows them. The app adds its free-text choice itself. */
export const placeList = z.object({
  places: z.array(place),
});

export type Place = z.input<typeof place>;

export type PlaceList = z.input<typeof placeList>;
