import { z } from "zod";
import { isHex6 } from "../infra/color";
import { JOURNEY_ID_PATTERN, JOURNEY_PLACE_KINDS, JOURNEY_SOURCE_IDS, MAX_CATCH_MARGIN_SEC, MAX_LEG_MINUTES, MAX_WALK_DISTANCE_M, PLACE_REF_PATTERN } from "./journey.constants";
import type { JourneyRoutesData, StoredJourneyRoutes } from "./journey.document";

const NON_EMPTY = "required non-empty string";

const id = z.string().regex(JOURNEY_ID_PATTERN, "must be 1-128 characters of a-z, 0-9 and -");
const placeRef = z.string().regex(PLACE_REF_PATTERN, `must be <kind>:<id>, kind one of ${JOURNEY_PLACE_KINDS.join(", ")} and id 1-128 characters of a-z, 0-9 and -`);
const nonEmpty = z.string().trim().min(1, NON_EMPTY);
const localizedName = z.strictObject({ ko: nonEmpty.describe("In Korean"), en: nonEmpty.describe("In English"), zh: nonEmpty.describe("In Chinese") });
const minutes = z.int().min(1).max(MAX_LEG_MINUTES).describe("Whole minutes this takes; a ride has rideMinutes instead");
const evidence = z.string().trim().min(1, "required: where the minutes come from").describe("Where the minutes come from: the tool or the count, and the day it was measured; never shown");
const rideMode = z.enum(["shuttle", "bus", "expressBus", "subway"]);
const platformId = z.string().min(1, NON_EMPTY).describe("The subway platform, as `subway-topology` names it; only at a subway_station");

const walkLeg = z.strictObject({
  kind: z.literal("walk"),
  from: placeRef.describe("For a walk: where it starts, as bus_stop:hssc-bus-lot, bus_stop_area:, subway_station: or skku_building: and an id"),
  to: placeRef.describe("For a walk: where it ends, written the same way"),
  minutes,
  distanceM: z.int().min(1).max(MAX_WALK_DISTANCE_M).describe("For a walk: its length in meters"),
  evidence,
  path: z.array(z.strictObject({ lat: z.number().min(-90).max(90).describe("Latitude"), lng: z.number().min(-180).max(180).describe("Longitude") })).min(2).optional().describe("For a walk: the line drawn on the map"),
});

const transferLeg = z.strictObject({ kind: z.literal("transfer"), at: placeRef.describe("For a transfer: the subway station"), fromPlatformId: platformId.describe("For a transfer: the platform the rider arrives at"), toPlatformId: platformId.describe("For a transfer: the platform the next train leaves from"), minutes, evidence });

const legStop = z.strictObject({ place: placeRef.describe("The stop or station, as bus_stop:nsc-n-center or subway_station:sadang"), platformId: platformId.optional() });

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be HH:mm, 00:00 to 23:59");
const rideMinutesBands = z
  .array(z.strictObject({ from: timeOfDay.describe("From this time of day, until the next entry's"), minutes: minutes.describe("Minutes the ride takes then") }))
  .min(1)
  .refine((bands) => bands.every((band, index) => index === 0 || (bands[index - 1]?.from ?? "") < band.from), "must start at strictly later times, in order");

const rideLeg = z.strictObject({
  kind: z.literal("ride"),
  line: id.describe("For a ride: the id of one of the lines above"),
  board: legStop.describe("For a ride: where to get on"),
  alight: legStop.describe("For a ride: where to get off"),
  rideMinutes: minutes.describe("For a ride: its minutes, used only when nothing live and no timetable gives the time at the end"),
  rideMinutesBands: z.strictObject({ weekday: rideMinutesBands.optional().describe("Monday to Friday, public holidays aside"), weekend: rideMinutesBands.optional().describe("Weekends and public holidays") }).optional().describe("For a ride: other minutes by time of day"),
  evidence,
});

const line = z.strictObject({
  id: id.describe("An id of your own that rides below use"),
  source: z.enum(JOURNEY_SOURCE_IDS).describe("Where its times come from: busTimetable, our shuttles; topis, city buses; subway"),
  sourceLineId: nonEmpty.describe("Its id there: a shuttle service, a bus route such as jongro07, or a subway line's code"),
  mode: rideMode.describe("What kind of vehicle it shows"),
  name: localizedName.describe("The name on the ride"),
  color: z.string().refine(isHex6, "must be 6-char hex string").describe("The line's color, six hex digits with no #"),
  icon: nonEmpty.describe("The drawing: shuttle, village, subway and so on"),
});

const option = z.strictObject({ id: id.describe("Names this way of going; once in its route"), name: localizedName.describe("Its name on the card"), mode: rideMode.describe("The vehicle it is listed under"), legs: z.array(z.discriminatedUnion("kind", [walkLeg, transferLeg, rideLeg])).min(1).describe("The way step by step, each starting where the one before ends") });

const route = z.strictObject({ id: id.describe("Names the route; the app asks for it"), name: localizedName.describe("Its name"), from: placeRef.describe("Where it starts, as skku_building:1, the HSSC main gate"), to: placeRef.describe("Where it ends, as skku_building:7, the NSC main gate"), options: z.array(option).min(1).describe("The ways of going it compares") });

export const journeyRoutesDataset = z.strictObject({
  catchMarginSec: z.int().min(0).max(MAX_CATCH_MARGIN_SEC).describe("Seconds a rider must be early to count as catching a vehicle"),
  lines: z.array(line).describe("Everything that is ridden below"),
  routes: z.array(route).describe("One for each direction"),
}) satisfies z.ZodType<JourneyRoutesData>;

export const storedJourneyRoutes = z.object({ revision: z.int().positive(), data: journeyRoutesDataset }) satisfies z.ZodType<StoredJourneyRoutes>;
