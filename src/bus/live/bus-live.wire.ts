import { z } from "zod";
import { call } from "../../shared/call.wire";
import { instant } from "../../shared/instant.wire";
import { operation, vehicle } from "../bus.wire";

const liveStation = z.object({
  /** the key inside the group: a stop can sit on a line twice, and a position can have none. */
  stationIndex: z.int().min(0),
  /** opaque, the stop page's id, resolving aliases; it can change with a bus-stops push, so never a key. */
  stopId: z.string().nullable(),
  /** the five-digit number on the pole's sign, display only; null on HSSC, whose stops carry none. */
  arsId: z.string().nullable(),
  operation,
  arrivals: z.array(call).max(2),
});

export const liveGroup = z.object({
  groupId: z.string(),
  /** a Jongno route's stations version, as /bus/config's; null for HSSC. */
  stationsVersion: z.string().nullable(),
  /** when its poller last wrote what this answer is built from; null when it has not written within a minute. */
  updatedAt: instant.nullable(),
  operation,
  vehicles: z.array(vehicle),
  stations: z.array(liveStation),
});

export const liveGroupMeta = z.object({
  /** the server's clock at +09:00 when it built the response; a client's clock offset is read from it. */
  serverNow: instant,
});

export type LiveGroup = z.input<typeof liveGroup>;
export type LiveStation = z.input<typeof liveStation>;
export type LiveGroupMeta = z.input<typeof liveGroupMeta>;
