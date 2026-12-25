import { z } from "zod";
import type { ScheduleStop } from "../../src/bus/stops/bus-stops.types";
import { campus } from "../../src/shared/campus.wire";
import { claimedPoles, unservedIds } from "./jongro-stations";
import { type Change, datasetKind, type Problem, type World } from "./kind";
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
}) satisfies z.ZodType<ScheduleStop>;

function leftPictures({ before, after }: Change<ScheduleStop>): Problem[] {
  const [old, next] = [before?.photo, after?.photo];
  if (!old || !next || old.original === next.original) return [];
  return Object.entries(next.localized ?? {})
    .filter(([lang, picture]) => picture === old.localized?.[lang as keyof typeof old.localized])
    .map(([lang]) => ({ path: ["photo", "localized", lang], message: "still the old picture, and these riders see it instead of the new original: delete this line, or give it a new picture" }));
}

/** The server's rules compare each of the two numbers only with itself. */
async function sharedPoles({ name, before, after }: Change<ScheduleStop>, world: World): Promise<Problem[]> {
  if (after === null || (after.arsIds ?? []).length + (after.topisIds ?? []).length === 0) return [];
  const polesOf = await claimedPoles(world);
  const known = new Set(before === null ? [] : polesOf(before).map(({ topisId }) => topisId));
  const added = polesOf(after).filter(({ topisId }) => !known.has(topisId));
  if (added.length === 0) return [];
  const others = await Promise.all((await world.names("stop")).filter((other) => other !== name).map(async (other) => ({ other, poles: polesOf((await world.value(`stop/${other}`)) as unknown as ScheduleStop) })));
  return added.flatMap(({ topisId, field, path }) =>
    others.flatMap(({ other, poles }) => {
      const held = poles.find((pole) => pole.topisId === topisId && pole.field !== field);
      return held === undefined ? [] : [{ path, message: `is the pole that stop/${other} holds already, by its ${held.field} ${held.id}: one pole is one stop, and the server would drop one of the two` }];
    }),
  );
}

export default datasetKind<ScheduleStop>({
  kind: "stop",
  shows: "A shuttle or HSSC stop's page: its name, picture, street view, map pin and walking guide",
  dataset: "bus-stops",
  slice: itemsIn(["stops"]),
  fields: stop,
  label: ({ name }) => name.ko,
  problems: leftPictures,
  editProblems: sharedPoles,
  warnings: async ({ arsIds = [], topisIds = [] }, _name, world) => [
    ...(await unservedIds(arsIds.map((id, i) => ({ id, path: ["arsIds", i] })), "arsId", world)),
    ...(await unservedIds(topisIds.map((id, i) => ({ id, path: ["topisIds", i] })), "topisId", world)),
  ],
});
