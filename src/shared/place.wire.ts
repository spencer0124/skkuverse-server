import { z } from "zod";
import { latLng } from "./lat-lng.wire";
import { linkAction } from "./link-action.wire";

// `kind` is an open enum: a client draws a kind it does not know from its name and coords.
export const place = z.object({
  kind: z.enum(["bus_stop", "bus_stop_area", "subway_station", "skku_building", "point"]),
  /** The owning catalog's id verbatim; null only for the rider's own location. */
  id: z.string().nullable(),
  name: z.string(),
  coords: latLng,
  /** The subway platform (KRIC id) boarded or alighted at. */
  platformId: z.string().nullable(),
  /** Where a tap goes; null when the place is not tappable. */
  action: linkAction.nullable(),
});

export type Place = z.input<typeof place>;
