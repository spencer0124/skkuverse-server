import { z } from "zod";
import { call } from "../../shared/call.wire";
import { instant } from "../../shared/instant.wire";
import { operation, servedStop, vehicle } from "../bus.wire";

const stopBlock = servedStop.omit({ map: true }).extend({
  arsIds: z.array(z.string()).optional(),
  stopAreaId: z.string().nullable(),
});

/** Exactly the live route's station entry at stationIndex for the same stored state. */
const liveEntry = z.object({
  kind: z.literal("live"),
  groupId: z.string(),
  label: z.string(),
  stationIndex: z.int().min(0),
  /** The next station with a stop, so a client tells a loop's two directions apart; null at a line's last index. */
  towards: z.string().nullable(),
  /** The direction the station lies on, as its /bus/config station names it; null where it names none. */
  direction: z.object({ id: z.string(), label: z.string() }).nullable(),
  /** Alight where riders may only get off (an HSSC drop-off-only stop), so a client never shows boarding there. */
  action: z.enum(["board", "alight"]),
  /** The stations version the index was placed by, the same as the live route's; null for HSSC. */
  stationsVersion: z.string().nullable(),
  updatedAt: instant.nullable(),
  operation,
  vehicles: z.array(vehicle),
  arrivals: z.array(call),
});

const timetableArrival = call.extend({ runDepartureAt: instant });

const timetableEntry = z.object({
  kind: z.literal("timetable"),
  groupId: z.string(),
  label: z.string(),
  serviceId: z.string(),
  routeType: z.string(),
  action: z.enum(["board", "alight"]),
  /** The smart schedule's status: active is running; arrivals is empty unless it is. */
  operation,
  vehicles: z.array(vehicle).max(0),
  /** Up to three runs, each listed until its time here passes, or its departure when no time is known here. */
  arrivals: z.array(timetableArrival),
});

// `kind` names what an entry serves; it is an open enum, and a client skips an entry of a kind it does not know.
export const busStopArrivals = z.object({
  stop: stopBlock,
  routes: z.array(z.discriminatedUnion("kind", [liveEntry, timetableEntry])),
});

export const busStopArrivalsMeta = z.object({
  /** The server's clock at +09:00 when it built the response, which a client's clock offset is read from. */
  serverNow: instant,
});

export type BusStopArrivals = z.input<typeof busStopArrivals>;
export type BusStopArrivalsMeta = z.input<typeof busStopArrivalsMeta>;
