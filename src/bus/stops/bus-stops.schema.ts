import { z } from "zod";
import { campus } from "../../shared/campus.wire";
import { ARS_ID_PATTERN, HSSC_POSITION_COUNT, LEGACY_POLE_ID_PREFIX, SLUG_LETTER_PATTERN, STOP_ID_PATTERN } from "../bus.constants";
import { TOPIS_STATION_ID_PATTERN } from "./bus-stops.constants";
import type { BusStopsData, StopArea, StoredBusStops } from "./bus-stops.document";
import type { ScheduleStop, SequenceStop } from "./bus-stops.types";

const arsId = z.string().regex(ARS_ID_PATTERN, "must be a five-digit ARS number");
const topisStationId = z.string().regex(TOPIS_STATION_ID_PATTERN, "must be a nine-digit TOPIS station id");

const stopId = z
  .string()
  .regex(STOP_ID_PATTERN, { error: "must be lower-case letters and digits in words joined by single hyphens", abort: true })
  .regex(SLUG_LETTER_PATTERN, "must hold a letter, so it is never a TOPIS pole's numeric stop id")
  .refine((id) => !id.startsWith(LEGACY_POLE_ID_PREFIX), `must not start with "${LEGACY_POLE_ID_PREFIX}", which a TOPIS pole's stop id takes`);

const stop = z.looseObject({ id: stopId, arsIds: z.array(arsId).optional(), topisIds: z.array(topisStationId).optional(), campus: campus.optional() }).transform((checked: unknown) => checked as ScheduleStop);

const hsscStation = z.strictObject({
  stopId: stopId.nullable(),
  name: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  isFirstStation: z.boolean(),
  isLastStation: z.boolean(),
  isRotationStation: z.boolean(),
  isAlightOnly: z.boolean().optional(),
  transferLines: z.array(z.strictObject({ line: z.string().min(1), color: z.string().min(1) })),
}).refine((station) => !(station.stopId === null && station.isAlightOnly), {
  path: ["isAlightOnly"],
  message: "a position with no stop is passed without stopping, so it cannot be drop-off only",
});

const topisOverlay = z.strictObject({
  name: z.strictObject({ en: z.string().min(1).optional(), zh: z.string().min(1).optional() }).optional(),
  subwayStationId: z.string().min(1).optional(),
});

const nonBlankText = z.string().regex(/\S/, "must not be blank");

const stopArea = z.strictObject({
  id: stopId,
  name: z.strictObject({ ko: nonBlankText, en: nonBlankText.optional(), zh: nonBlankText.optional() }),
  stopIds: z.array(z.string().regex(STOP_ID_PATTERN, "must be a stop id")).min(2, "must list at least two stops"),
}) satisfies z.ZodType<StopArea>;

function addStopAreaIdIssues({ stops, stopAreas = [] }: BusStopsData, context: z.RefinementCtx): void {
  const stopIds = new Set(stops.map((each) => each.id));
  const earlierIds = new Set<string>();
  stopAreas.forEach(({ id }, index) => {
    if (stopIds.has(id)) context.addIssue({ code: "custom", path: ["stopAreas", index, "id"], message: `"${id}" is a stop id too` });
    else if (earlierIds.has(id)) context.addIssue({ code: "custom", path: ["stopAreas", index, "id"], message: `"${id}" is the id of an earlier area too` });
    earlierIds.add(id);
  });
}

export const busStopsDataset = z.strictObject({
  stops: z.array(stop),
  sequences: z.record(z.string(), z.record(z.string(), z.array(z.custom<SequenceStop>()))),
  hssc: z.strictObject({
    stations: z.array(hsscStation).length(HSSC_POSITION_COUNT, `must list exactly ${HSSC_POSITION_COUNT} positions, the count the HSSC realtime view fills`),
  }),
  topis: z.record(arsId, topisOverlay).optional(),
  stopAreas: z.array(stopArea).optional(),
}).superRefine(addStopAreaIdIssues) satisfies z.ZodType<BusStopsData>;

export const storedBusStops = z.object({ revision: z.int().positive(), data: busStopsDataset }) satisfies z.ZodType<StoredBusStops>;
