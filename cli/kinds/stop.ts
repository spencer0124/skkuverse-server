import { z } from "zod";
import type { ScheduleStop } from "../../src/bus/stops/bus-stops.types";
import { campus } from "../../src/shared/campus.wire";
import { type Change, datasetKind, type Problem } from "./kind";
import { itemsIn } from "./slices";
import { coordinates, localized, url } from "./stop-fields";

const stop = z.strictObject({
  id: z.string().describe("Never changes: the app and saved links hold it"),
  name: localized.describe("Name on the stop's page and in every list"),
  detail: localized.optional().describe("Where exactly to stand, under the name"),
  coords: coordinates.optional().describe("Where the pin is on the map"),
  photo: z
    .strictObject({
      original: url.describe("The picture for a language that has none of its own below"),
      localized: z
        .strictObject({
          ko: url.optional().describe("Korean riders see this one, not the original"),
          en: url.optional().describe("English riders see this one, not the original"),
          zh: url.optional().describe("Chinese riders see this one, not the original"),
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
        .array(z.strictObject({ id: z.string(), kind: z.literal("subwayExit"), number: z.int(), name: localized, coords: coordinates }))
        .optional()
        .describe("Subway exits drawn on the stop's small map"),
      walks: z
        .array(z.strictObject({ from: z.string(), to: z.string(), path: z.array(coordinates) }))
        .optional()
        .describe('Walking lines on that map; "stop" is the stop itself, any other end a place\'s id'),
    })
    .optional(),
  subwayStationId: z.string().optional().describe("The subway station the page links to"),
  arsIds: z.array(z.string()).optional().describe("Five-digit numbers of the city bus poles that are this stop"),
  topisIds: z.array(z.string()).optional().describe("Nine-digit station ids of poles with no five-digit number"),
  campus: campus.optional().describe("The campus the stop is listed under; none for a stop outside both"),
}) satisfies z.ZodType<ScheduleStop>;

/** The server serves a language's own picture before the original, so a new original alone reaches none of those riders. */
function leftPictures({ verb, before, after }: Change<ScheduleStop>): Problem[] {
  const [old, next] = [before?.photo, after?.photo];
  if (verb !== "apply" || !old || !next || old.original === next.original) return [];
  return Object.entries(next.localized ?? {})
    .filter(([lang, picture]) => picture === old.localized?.[lang as keyof typeof old.localized])
    .map(([lang]) => ({ path: ["photo", "localized", lang], message: "still the old picture, and these riders see it instead of the new original: delete this line, or give it a new picture" }));
}

export default datasetKind<ScheduleStop>({
  kind: "stop",
  shows: "A shuttle or HSSC stop's page: its name, picture, street view, map pin and walking guide",
  dataset: "bus-stops",
  slice: itemsIn(["stops"]),
  fields: stop,
  label: ({ name }) => name.ko,
  problems: leftPictures,
});
