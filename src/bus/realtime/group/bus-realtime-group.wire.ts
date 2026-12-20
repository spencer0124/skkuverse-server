import { z } from "zod";
import { realtimeArrival as arrival } from "../../bus.wire";

const crowding = arrival.shape.crowding;

const legacyBusFields = {
  /**
   * the 0-based index of the bus's last passed stop in the group's station list; a Jongro bus's is TOPIS's
   * sectOrd − 1, so a bus at route 02's loop end sits on the last index, not on the first stop that shares its stop id.
   */
  stationIndex: z.int(),
  carNumber: z.string(),
  estimatedTime: z.number().meta({ deprecated: true, description: "Legacy: seconds at the last passed stop; tracked buses carry tracked.status" }),
  latitude: z.string().optional(),
  longitude: z.string().optional(),
};

/**
 * s (stationIndex plus the section fraction; knot 0's floor is stationIndex) at `at`, +09:00, read against
 * meta.serverNow. Ascending: the observation, an atStop bus's departure, up to three next stops at TOPIS's re-based
 * times (the first at 4 m/s without one), 20 s or more apart; the app moves linearly and holds at the last knot.
 */
const trajectory = z.array(z.object({ at: z.iso.datetime({ offset: true }), s: z.number().min(0) })).min(1);

const trackedCommon = {
  vehicleId: z.string(),
  observedAt: z.iso.datetime({ offset: true }),
  crowding,
  isLastBus: z.boolean(),
};

/**
 * status is an extensible enum: a client falls back to the top-level fields on a status it does not know.
 * waiting = standing still at a terminal (first, last or turnaround stop) or a departure-wait text on its next-stop row.
 */
const trackedStatus = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("running"),
    ...trackedCommon,
    /** sectDist / fullSectDist, from the last passed stop toward the next one. */
    progress: z.number().min(0).max(1),
    segmentMeters: z.int(),
    /** the next stop's travel time re-based from its arrival row's mkTm to observedAt, floored at 0. */
    nextStopInSec: z.int().min(0).nullable(),
    trajectory,
  }),
  z.object({ status: z.literal("atStop"), ...trackedCommon, trajectory }),
  z.object({ status: z.literal("waiting"), ...trackedCommon }),
]);

/**
 * kind is an extensible enum and the export stays open: a client treats an unknown kind or
 * status, or a missing required member, as an estimated bus and renders its top-level fields.
 */
const realtimeBus = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("estimated"), ...legacyBusFields }),
  z.object({ kind: z.literal("tracked"), ...legacyBusFields, tracked: trackedStatus }),
]);

const stationEta = z.object({
  stationIndex: z.int(),
  eta: z.string().meta({ deprecated: true, description: "Legacy: read arrivals[].message" }),
  arrivals: z.array(arrival),
});

export const realtimeGroup = z
  .object({
    groupId: z.string(),
    buses: z.array(realtimeBus),
    stationEtas: z.array(stationEta),
    stationsVersion: z.string().optional(),
  })
  .meta({ deprecated: true, description: "Deprecated: frozen; read GET /bus/live/:groupId (bus-live.liveGroup)" });

export const realtimeGroupMeta = z.object({
  /** the server's KST wall clock as "hh:mm AM/PM". */
  currentTime: z.string(),
  totalBuses: z.int(),
  /** the server's clock at +09:00 when it built the response, which the app reads trajectory instants against. */
  serverNow: z.iso.datetime({ offset: true }),
});

export type RealtimeGroup = z.input<typeof realtimeGroup>;
export type RealtimeGroupMeta = z.input<typeof realtimeGroupMeta>;
export type RealtimeBus = z.input<typeof realtimeBus>;
export type TrackedStatus = z.input<typeof trackedStatus>;
export type StationEta = z.input<typeof stationEta>;
export type RealtimeArrival = z.input<typeof arrival>;
