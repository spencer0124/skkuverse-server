import { z } from "zod";
import { instant } from "../shared/instant.wire";
import { latLng } from "../shared/lat-lng.wire";
import { vehicle as modeVehicle } from "../shared/vehicle.wire";

export const servedSequenceStop = z.object({
  label: z.string(),
  action: z.enum(["board", "alight"]),
  timing: z.enum(["scheduled", "estimated"]),
  stopId: z.string().optional(),
  note: z.string().optional(),
  detail: z.string().optional(),
});

export const stopMap = z.object({
  markers: z.array(z.object({ id: z.string(), kind: z.literal("subwayExit"), label: z.string(), number: z.int(), coords: latLng })),
  paths: z.array(z.object({ kind: z.literal("walk"), from: z.string(), to: z.string(), points: z.array(latLng) })),
});

const stopSubwayStation = z.object({ id: z.string(), title: z.string() });

export const servedStop = z.object({
  id: z.string(),
  name: z.string(),
  detail: z.string().optional(),
  coords: latLng.optional(),
  photoUrl: z.string().optional(),
  streetViewUrl: z.string().optional(),
  map: stopMap.optional(),
  subwayStation: stopSubwayStation.optional(),
});

const crowding = z.enum(["relaxed", "normal", "crowded"]);

/** Deprecated with GET /bus/realtime/data/:groupId. */
export const realtimeArrival = z.object({
  /** Whole minutes, at least 1, for a running bus only. */
  minutes: z.int().nullable(),
  stopsAway: z.int().nullable(),
  /** From the bus's text, which wins over its numbers, except a waiting tracked vehicle's, which reads waiting. */
  state: z.enum(["running", "arriving", "waiting", "ended", "noInfo", "unknown"]),
  isLastBus: z.boolean(),
  carNumber: z.string().nullable(),
  crowding: crowding.nullable(),
  /** Card taps in minus taps out, so riders who skip the tap out are still counted. */
  passengerCount: z.int().nullable(),
  message: z.string(),
});

/** positionAt is when the source saw the vehicle there, checkedAt when this server last fetched. */
export const vehiclePosition = z.object({
  stationIndex: z.int().min(0),
  status: z.enum(["inTransit", "atStop", "waitingToDepart"]),
  progress: z.number().min(0).max(1).nullable(),
  sectionMeters: z.int().nullable(),
  coords: latLng.nullable(),
  nextStationAt: instant.nullable(),
  positionAt: instant,
  checkedAt: instant,
});

/** s is stationIndex plus the section's fraction; on a loop it may pass the last index, read mod the station count. */
const trajectoryKnot = z.object({ at: instant, s: z.number().min(0) });

/** Each vehicle a response mentions, once; trajectory is null when it is not moving or has no position. */
export const vehicle = modeVehicle.extend({
  plateNumber: z.string().nullable(),
  position: vehiclePosition.nullable(),
  trajectory: z.array(trajectoryKnot).min(1).nullable(),
});

/** running, ended, suspended (a timetable only) or noData. */
export const operation = z.enum(["running", "ended", "suspended", "noData"]);

export type ServedSequenceStop = z.input<typeof servedSequenceStop>;
export type StopMap = z.input<typeof stopMap>;
export type ServedStop = z.input<typeof servedStop>;
export type Vehicle = z.input<typeof vehicle>;
export type VehiclePosition = z.input<typeof vehiclePosition>;
export type Operation = z.input<typeof operation>;
