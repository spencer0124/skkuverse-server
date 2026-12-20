import { z } from "zod";
import { campus } from "../../shared/campus.wire";
import { latLng } from "../../shared/lat-lng.wire";

/** Every language in one body, so a shared cache may keep it; each is what a request in that language is served. */
const localizedText = z.object({ ko: z.string(), en: z.string(), zh: z.string() });

const liveRoute = z.object({
  kind: z.literal("live"),
  groupId: z.string(),
  label: localizedText,
  stationIndex: z.int().min(0),
  /** The next station with a stop; null at a line's last station. */
  towards: localizedText.nullable(),
  /** Alight where riders may only get off (an HSSC drop-off-only stop). */
  action: z.enum(["board", "alight"]),
});

/** A timetabled service at this stop; its label names the direction, so it carries no towards. */
const timetableRoute = z.object({
  kind: z.literal("timetable"),
  groupId: z.string(),
  label: localizedText,
  serviceId: z.string(),
  routeType: z.string(),
  action: z.enum(["board", "alight"]),
});

const listedStop = z.object({
  id: z.string(),
  name: localizedText,
  /** The stop's own, else its pole's on the stored route line; null until either is known. */
  coords: latLng.nullable(),
  /** The TOPIS ARS numbers of the poles it stands for; null for a local stop that aliases none. */
  arsIds: z.array(z.string()).nullable(),
  campus: campus.nullable(),
  /** The stop area a journey planner picks it through; null in none. Pins and pages stay one per stop. */
  stopAreaId: z.string().nullable(),
  /** `kind` is an open enum, and a client skips a kind it does not know. */
  routes: z.array(z.discriminatedUnion("kind", [liveRoute, timetableRoute])),
});

export const busStopList = z.object({
  stops: z.array(listedStop),
});

export type BusStopList = z.input<typeof busStopList>;
