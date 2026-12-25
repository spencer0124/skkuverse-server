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
  stopId: stopId.nullable().describe("The stop's id in `list stop`; null exactly at the two places the bus passes without stopping, the 6th and the 8th"),
  name: z.string().min(1).describe("Korean, shown in every language. Keep a mark in brackets, such as [하차전용], until every installed version reads isAlightOnly"),
  subtitle: z.string().min(1).optional().describe("Leave it out: one text would be shown in every language"),
  isFirstStation: z.boolean().describe("true at the first position only"),
  isLastStation: z.boolean().describe("true at the last position only"),
  isRotationStation: z.boolean().describe("true where the line turns back"),
  isAlightOnly: z.boolean().optional().describe("true at a stop where riders may only get off; not where stopId is null"),
  transferLines: z.array(z.strictObject({ line: z.string().min(1).describe("The subway line's short name, such as 4"), color: z.string().min(1).describe("The line's color, six hex digits with no #") })).describe("Subway lines a rider can change to here"),
}).refine((station) => !(station.stopId === null && station.isAlightOnly), {
  path: ["isAlightOnly"],
  message: "a position with no stop is passed without stopping, so it cannot be drop-off only",
});

const topisOverlay = z.strictObject({
  name: z.strictObject({ en: z.string().min(1).optional().describe("In English; the Korean when left out"), zh: z.string().min(1).optional().describe("In Chinese; the English, or the Korean, when left out") }).optional().describe("Its name in other languages; the Korean one comes from TOPIS"),
  subwayStationId: z.string().min(1).optional().describe("The subway station the stop's page links to, as `list station-pin` names it"),
});

const nonBlankText = z.string().regex(/\S/, "must not be blank");

const stopArea = z.strictObject({
  id: stopId.describe("Never changes, and is no stop's id"),
  name: z.strictObject({ ko: nonBlankText.describe("In Korean"), en: nonBlankText.optional().describe("In English; the Korean when left out"), zh: nonBlankText.optional().describe("In Chinese; the English, or the Korean, when left out") }).describe("What riders call the place"),
  stopIds: z.array(z.string().regex(STOP_ID_PATTERN, "must be a stop id")).min(2, "must list at least two stops").describe("The ids of our own stops, and the nine-digit TOPIS ids of city bus poles; all within 150 m of their middle, each in one area only"),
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
