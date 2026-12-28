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

const localized = z.strictObject({
  ko: z.string().describe("In Korean"),
  en: z.string().optional().describe("In English; the Korean when left out"),
  zh: z.string().optional().describe("In Chinese; the English, or the Korean, when left out"),
});

const coordinates = z.strictObject({ lat: z.number().describe("Latitude, as 37.587893"), lng: z.number().describe("Longitude, as 126.994075") });

/** Every field of a stop. The data CLI reads a stop by this, strictly; the server reads one loosely, by `stop`, which checks only the fields it names. */
export const stopFields = z.strictObject({
  id: z.string().describe("Never changes: the app and saved links hold it"),
  name: localized.describe("Name on the stop's page and in every list"),
  detail: localized.optional().describe("Where exactly to stand, under the name"),
  coords: coordinates.optional().describe("Where the pin is on the map"),
  photo: z
    .strictObject({
      original: z.string().describe("The picture for a language that has none of its own below"),
      localized: z
        .strictObject({
          ko: z.string().optional().describe("Korean riders see this one, not the original"),
          en: z.string().optional().describe("English riders see this one, not the original"),
          zh: z.string().optional().describe("Chinese riders see this one, not the original"),
        })
        .optional()
        .describe("Pictures with text in them, one per language; leave all of it out when one picture serves everyone"),
    })
    .optional(),
  panorama: z
    .strictObject({
      panoId: z.string().describe("The 22-character id of a NAVER street view"),
      pan: z.int().describe("Direction the view faces, -180 to 180"),
      tilt: z.int().describe("Up or down, -90 to 90"),
      fov: z.int().describe("Zoom, 25 (close) to 80 (wide)"),
    })
    .optional(),
  guide: z
    .strictObject({
      places: z
        .array(z.strictObject({
            id: z.string().describe("A name of your own that walks below use, such as exit4; not \"stop\""),
            kind: z.literal("subwayExit"),
            number: z.int().describe("The exit's number, drawn in the marker"),
            name: localized.describe("Its name, such as 4번 출구"),
            coords: coordinates.describe("Where the exit is"),
          }))
        .optional()
        .describe("Subway exits drawn on the stop's small map; the stop itself needs coords"),
      walks: z
        .array(z.strictObject({
            from: z.string().describe("The id of a place above where riders board here; \"stop\" where they get off"),
            to: z.string().describe("\"stop\" where riders board here; the id of a place above where they get off"),
            path: z.array(coordinates).describe("The way on foot, 500 m at most; its first and last points are exactly the coords of from and to. Take the points between from a map's walking route: two points alone draw a straight line, through buildings too"),
          }))
        .optional()
        .describe('Walking lines on that map; "stop" is the stop itself, any other end a place\'s id'),
    })
    .optional(),
  subwayStationId: z.string().optional().describe("The subway station the page links to"),
  arsIds: z.array(z.string()).optional().describe("Five-digit numbers of the city bus poles that are this stop, only when someone saw on site that it is one pole: the two pages become one. Prefer topisIds, which are never reused"),
  topisIds: z.array(z.string()).optional().describe("Nine-digit TOPIS ids of the city bus poles that are this stop, as `jongro-stop-list` holds them; the same rule as arsIds"),
  campus: campus.optional().describe("The campus the stop is listed under; none for a stop outside both"),
} satisfies Record<keyof ScheduleStop, z.ZodType>) satisfies z.ZodType<ScheduleStop>;

/** Every field of one stop in a sequence, read by the data CLI; the server takes a sequence stop as stored. */
export const sequenceStopFields = z.strictObject({
  stopId: z.string().optional().describe("The stop's id; a place that is no stop has a label instead"),
  label: localized.optional().describe("The name of a place that is no stop; not together with stopId"),
  note: localized.optional().describe("Small text beside the stop"),
  detail: localized.optional().describe("Where exactly to stand, on this route only"),
  action: z.enum(["board", "alight"]).describe("What riders do here"),
  timing: z.enum(["scheduled", "estimated"]).describe("Whether the timetable gives a time here or the server estimates one"),
} satisfies Record<keyof SequenceStop, z.ZodType>) satisfies z.ZodType<SequenceStop>;

const stop = z
  .looseObject({ id: stopId, arsIds: z.array(arsId).optional(), topisIds: z.array(topisStationId).optional(), campus: campus.optional() } satisfies Partial<Record<keyof ScheduleStop, z.ZodType>>)
  .transform((checked: unknown) => checked as ScheduleStop);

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
