import { z } from "zod";
import { isHex6 } from "../infra/color";
import { campus } from "../shared/campus.wire";
import { MAX_UPSTREAM_PLATFORMS } from "./subway.constants";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PLATFORM_ID = /^[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+$/;
const SEOUL_STATION_CODE = /^\d{4}$/;
const SUBWAY_ID = /^\d{4}$/;
const STATN_ID = /^\d{10}$/;
const FR_CODE = /^[A-Z]?\d{1,4}(-\d+)?$/;

const localizedName = z.strictObject({ ko: z.string().min(1).describe("In Korean"), en: z.string().min(1).describe("In English"), zh: z.string().min(1).describe("In Chinese") });

const hex6 = z.string().refine(isHex6, "must be six hex digits with no #");

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const glyph = z.string().refine((text) => [...GRAPHEMES.segment(text)].length === 1, "must be exactly one character");

const lineMarkerFile = z.strictObject({ text: z.strictObject({ ko: glyph, en: glyph, zh: glyph }), color: hex6 });

export const platformId = z.string().regex(PLATFORM_ID, { error: "must be <operator>-<line>-<station>" });

const subwayLineFile = z.strictObject({
  code: z.string().min(1),
  name: localizedName,
  color: hex6,
  marker: lineMarkerFile,
  seoul: z.strictObject({
    subwayId: z.string().regex(SUBWAY_ID),
    lineName: z.string().min(1),
    trainMapLine: z.string().min(1).optional(),
    trainNumbers: z.enum(["timetable", "circle", "trainset"]),
  }),
});

const platformTimetable = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("korail") }),
  z.strictObject({ source: z.literal("seoul-station"), stationCode: z.string().regex(SEOUL_STATION_CODE, { error: "must be four digits" }) }),
  z.strictObject({ source: z.literal("shinbundang") }),
]);

export const platformDirection = z.strictObject({
  name: localizedName.describe("The heading of this direction on the arrival board, such as 서울 방면"),
  upstreamPlatformIds: z.array(platformId).max(MAX_UPSTREAM_PLATFORMS).describe("The platforms a train passes before this one, nearest first, three at most; the first is the previous station"),
  watchedPlatformIds: z.array(platformId).describe("The platforms before those, nearest first, where a train is looked for too"),
  nextPlatformId: platformId.describe("The platform after this one"),
});

const networkPlatform = z.strictObject({
  id: platformId,
  line: z.string().min(1),
  statnId: z.string().regex(STATN_ID, { error: "must be ten digits" }),
  frCode: z.string().regex(FR_CODE, { error: "must be a station number such as 420, P153 or D7" }),
  timetable: platformTimetable,
});

const subwayPlatformFile = networkPlatform.extend({ directions: z.strictObject({ up: platformDirection, down: platformDirection }) });

const stationFields = { id: z.string().regex(SLUG, { error: "must be a lowercase slug" }), name: localizedName, seoulName: z.string().min(1), campus: campus.nullable() };

const subwayStationFile = z.strictObject({ ...stationFields, platforms: z.array(subwayPlatformFile).min(1) });

export const subwayNeighbor = z.strictObject({ line: z.string().min(1).describe("The code of its line, such as 1 or K1"), seoulName: z.string().min(1).describe("Its name exactly as Seoul's live arrivals write it"), trainMapName: z.string().min(1).optional().describe("Its name on Seoul Metro's train map, where that is another"), name: localizedName.optional().describe("Its name for riders; needed for a previous or next station and wherever stationId is set"), stationId: z.string().regex(SLUG, { error: "must be a lowercase slug" }).optional().describe("Its English name in small letters with hyphens, when a journey rides past it; together with coords"), coords: z.strictObject({ lat: z.number().describe("Latitude"), lng: z.number().describe("Longitude") }).optional().describe("Where it is, by the rule of `station-pin`") });

export const subwayNetwork = z.strictObject({
  lines: z.array(subwayLineFile).min(1),
  stations: z.array(z.strictObject({ ...stationFields, platforms: z.array(networkPlatform).min(1) })).min(1),
});

export const subwayRegistryFile = z.strictObject({
  lines: z.array(subwayLineFile).min(1),
  stations: z.array(subwayStationFile).min(1),
  neighbors: z.record(platformId, subwayNeighbor),
});
